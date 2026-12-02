import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  IsNull,
  MoreThan,
  Repository,
} from 'typeorm';
import { EventBusService } from '../../../shared/events';
import type { RequestMeta } from '../../../shared/http/request-meta.decorator';
import { PasswordHasher } from '../../../shared/security/password-hasher';
import {
  generateSecureToken,
  hashToken,
} from '../../../utils/crypto/secure-token';
import { maskEmail } from '../../../utils/email';
import { parseNit } from '../../../utils/nit';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import { AuditService } from '../../audit/audit.service';
import type { Tenant } from '../../tenants/entities/tenant.entity';
import {
  MembershipRoleName,
  PERSON_ROLES,
} from '../../users/entities/membership-role.entity';
import { User, UserStatus } from '../../users/entities/user.entity';
import { MembershipsService } from '../../users/memberships.service';
import { UsersService } from '../../users/users.service';
import { AuthSessionsService } from '../auth-sessions.service';
import {
  PasswordResetAudience,
  PasswordResetToken,
} from './entities/password-reset-token.entity';
import {
  PASSWORD_RESET_UNUSABLE_MESSAGES,
  unusableReason,
} from './password-reset-rules';
import {
  PASSWORD_RESET_OPTIONS,
  type PasswordResetOptions,
} from './password-reset.config';

export interface PasswordResetPreview {
  /** Correo enmascarado del destinatario del enlace. */
  email: string;
  expiresAt: Date;
  audience: PasswordResetAudience;
}

export interface PasswordResetCompleted {
  audience: PasswordResetAudience;
}

interface ResetTarget {
  user: User;
  audience: PasswordResetAudience;
  tenant: Tenant | null;
}

interface IssuedReset {
  reset: PasswordResetToken;
  token: string;
}

/**
 * Recuperación de contraseña de los usuarios de un conjunto. Las solicitudes
 * nunca revelan si la cuenta existe: el controlador responde lo mismo siempre
 * y el correo sale por el bus sin esperar al envío.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    @InjectRepository(PasswordResetToken)
    private readonly resets: Repository<PasswordResetToken>,
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
    private readonly sessions: AuthSessionsService,
    private readonly passwordHasher: PasswordHasher,
    private readonly eventBus: EventBusService,
    private readonly audit: AuditService,
    @Inject(PASSWORD_RESET_OPTIONS)
    private readonly options: PasswordResetOptions,
  ) {}

  /** El NIT identifica el conjunto; el enlace va al correo de su administrador. */
  async requestForAdministrator(nit: string, meta: RequestMeta): Promise<void> {
    const parsed = parseNit(nit);
    if (!parsed.valid) return;

    const memberships = await this.memberships.findOperableByTenantTaxId(
      parsed.normalized,
      MembershipRoleName.Administrador,
    );
    for (const membership of memberships) {
      await this.issueAndNotify(
        {
          user: membership.user as User,
          audience: PasswordResetAudience.Administrator,
          tenant: membership.tenant ?? null,
        },
        meta,
      );
    }
  }

  /** Solo cuentas con acceso operable por el acceso de personas (cualquier rol salvo administrador). */
  async requestForResident(email: string, meta: RequestMeta): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user) return;

    const memberships = await this.memberships.findOperableForUserWithRoles(
      user.id,
      PERSON_ROLES,
    );
    if (memberships.length === 0) return;

    await this.issueAndNotify(
      {
        user,
        audience: PasswordResetAudience.Resident,
        tenant:
          memberships.length === 1 ? (memberships[0].tenant ?? null) : null,
      },
      meta,
    );
  }

  async validate(token: string): Promise<PasswordResetPreview> {
    const manager = this.dataSource.manager;
    const reset = await this.findUsable(token, manager);
    const user = await this.loadEligibleUser(reset, manager);
    return {
      email: maskEmail(user.email),
      expiresAt: reset.expiresAt,
      audience: reset.audience,
    };
  }

  /**
   * Define la contraseña nueva con bloqueo de la fila del enlace (dos
   * confirmaciones simultáneas no pueden prosperar), desbloquea la cuenta,
   * invalida los demás enlaces y cierra todas las sesiones abiertas.
   */
  async confirm(
    token: string,
    password: string,
    meta: RequestMeta,
  ): Promise<PasswordResetCompleted> {
    const passwordHash = await this.passwordHasher.hash(password);

    return this.dataSource.transaction(async (manager) => {
      const reset = await this.findUsable(token, manager, true);
      const user = await this.loadEligibleUser(reset, manager);

      await this.users.changePassword(user.id, passwordHash, manager);
      await manager
        .getRepository(PasswordResetToken)
        .update(reset.id, { usedAt: new Date() });
      await this.revokePending(user.id, manager);
      await this.sessions.revokeAllForUser(user.id, manager);
      await this.audit.record(
        {
          actorUserId: user.id,
          action: AuditAction.PasswordResetCompleted,
          entityType: AuditEntityType.User,
          entityId: user.id,
          newValues: { audience: reset.audience, sessionsRevoked: true },
          meta,
        },
        manager,
      );

      return { audience: reset.audience };
    });
  }

  private async issueAndNotify(
    target: ResetTarget,
    meta: RequestMeta,
  ): Promise<void> {
    if (!isEligible(target.user)) return;

    const issued = await this.dataSource.transaction((manager) =>
      this.issue(target, meta, manager),
    );
    if (!issued) return;

    this.eventBus.emit('password-reset.requested', {
      resetId: issued.reset.id,
      email: target.user.email,
      resetToken: issued.token,
      expiresAt: issued.reset.expiresAt,
      audience: target.audience,
      tenantName: target.tenant?.name ?? null,
    });
  }

  /**
   * Bloquea la fila del usuario para serializar solicitudes simultáneas.
   * Dentro de la espera mínima no emite un enlace nuevo (evita bombardear el
   * buzón); fuera de ella, el enlace nuevo reemplaza a los pendientes.
   */
  private async issue(
    { user, audience, tenant }: ResetTarget,
    meta: RequestMeta,
    manager: EntityManager,
  ): Promise<IssuedReset | null> {
    await manager
      .getRepository(User)
      .findOne({ where: { id: user.id }, lock: { mode: 'pessimistic_write' } });

    const repository = manager.getRepository(PasswordResetToken);
    if (await this.isCoolingDown(user.id, repository)) return null;

    await this.revokePending(user.id, manager);
    const token = generateSecureToken();
    const reset = await repository.save(
      repository.create({
        userId: user.id,
        tokenHash: hashToken(token),
        audience,
        expiresAt: new Date(Date.now() + this.options.ttlMinutes * 60_000),
      }),
    );

    await this.audit.record(
      {
        actorUserId: null,
        tenantId: tenant?.id ?? null,
        action: AuditAction.PasswordResetRequested,
        entityType: AuditEntityType.User,
        entityId: user.id,
        newValues: { audience },
        meta,
      },
      manager,
    );
    return { reset, token };
  }

  private isCoolingDown(
    userId: string,
    repository: Repository<PasswordResetToken>,
  ): Promise<boolean> {
    const since = new Date(
      Date.now() - this.options.resendCooldownSeconds * 1000,
    );
    return repository.existsBy({ userId, createdAt: MoreThan(since) });
  }

  private async revokePending(
    userId: string,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .getRepository(PasswordResetToken)
      .update(
        { userId, usedAt: IsNull(), revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
  }

  private async findUsable(
    token: string,
    manager: EntityManager,
    lockForUpdate = false,
  ): Promise<PasswordResetToken> {
    const reset = await manager.getRepository(PasswordResetToken).findOne({
      where: { tokenHash: hashToken(token) },
      ...(lockForUpdate
        ? { lock: { mode: 'pessimistic_write' as const } }
        : {}),
    });
    if (!reset) {
      throw new BadRequestException(PASSWORD_RESET_UNUSABLE_MESSAGES.NOT_FOUND);
    }

    const reason = unusableReason(reset);
    if (reason) {
      throw new BadRequestException(PASSWORD_RESET_UNUSABLE_MESSAGES[reason]);
    }
    return reset;
  }

  /** La cuenta pudo deshabilitarse después de pedir el enlace. */
  private async loadEligibleUser(
    reset: PasswordResetToken,
    manager: EntityManager,
  ): Promise<User> {
    const user = await manager
      .getRepository(User)
      .findOneBy({ id: reset.userId });
    if (!user || !isEligible(user)) {
      throw new BadRequestException(PASSWORD_RESET_UNUSABLE_MESSAGES.NOT_FOUND);
    }
    return user;
  }
}

/**
 * Solo cuentas activas que ya definieron contraseña (las pendientes se activan
 * con su invitación). El SUPERADMIN se restablece únicamente por CLI.
 */
function isEligible(user: User): boolean {
  return (
    user.status === UserStatus.Active &&
    user.passwordHash !== null &&
    user.platformRole === null
  );
}
