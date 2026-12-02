import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { EventBusService } from '../../shared/events';
import {
  generateSecureToken,
  hashToken,
} from '../../utils/crypto/secure-token';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import {
  PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import { Property } from '../properties/entities/property.entity';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import { locationSchemeOf, Tenant } from '../tenants/entities/tenant.entity';
import { isSeated, memberValues } from './council-member-rules';
import { CouncilQueryService } from './council-query.service';
import { COUNCIL_OPTIONS, type CouncilOptions } from './council.config';
import { type CouncilMemberView, memberDisplayName } from './council.views';
import type { AppointCouncilMemberDto } from './dto/council-member.dto';
import {
  COUNCIL_MEMBERSHIP_UNIQUE,
  COUNCIL_SINGLE_ROLE_UNIQUE,
  CouncilMember,
  CouncilMemberStatus,
  CouncilRole,
} from './entities/council-member.entity';

const NOT_AN_OWNER =
  'La persona elegida no está registrada como propietaria en el censo del conjunto.';
const NOT_SEATED =
  'El nombramiento ya fue rechazado o retirado; queda solo en el historial.';

interface AcceptanceLink {
  token: string;
  expiresAt: Date;
}

/** Nombramiento ya guardado, con lo necesario para notificarlo después del commit. */
interface Notifiable {
  member: CouncilMember;
  tenantName: string;
  propertyLabel: string;
  link?: AcceptanceLink;
}

/**
 * Gestión del consejo de administración por parte del administrador: cada
 * cambio se audita en la misma transacción y el correo sale por el bus
 * después del commit. Los cupos los garantizan los índices únicos parciales.
 */
@Injectable()
export class CouncilService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: CouncilQueryService,
    private readonly audit: AuditService,
    private readonly eventBus: EventBusService,
    @Inject(COUNCIL_OPTIONS) private readonly options: CouncilOptions,
  ) {}

  async appoint(
    tenantId: string,
    { occupantId, role }: AppointCouncilMemberDto,
    actor: AuditActor,
  ): Promise<CouncilMemberView> {
    const notifiable = await this.seatTransaction(async (manager) => {
      const owner = await findOwner(manager, tenantId, occupantId);
      const email = owner.membership!.user!.email;
      const link = this.newLink();
      const repository = manager.getRepository(CouncilMember);
      const member = await repository.save(
        repository.create({
          tenantId,
          propertyId: owner.propertyId,
          membershipId: owner.membershipId,
          memberName: memberDisplayName(owner.membership!, email),
          memberEmail: email,
          role,
          status: CouncilMemberStatus.Pending,
          tokenHash: hashToken(link.token),
          tokenExpiresAt: link.expiresAt,
          createdById: actor.actorUserId,
        }),
      );
      await this.record(manager, actor, member, {
        action: AuditAction.CouncilMemberAppointed,
        newValues: {
          ...memberValues(member),
          propertyId: member.propertyId,
          membershipId: member.membershipId,
        },
      });
      return this.notifiable(manager, member, link);
    });
    this.notifyAppointed(notifiable);
    return this.queries.view(tenantId, notifiable.member.id);
  }

  /** Cambiar el rol exige una nueva aceptación: vuelve a pendiente con otro enlace. */
  async changeRole(
    tenantId: string,
    id: string,
    role: CouncilRole,
    actor: AuditActor,
  ): Promise<CouncilMemberView> {
    const notifiable = await this.seatTransaction(async (manager) => {
      const member = await this.lockSeated(manager, tenantId, id);
      if (member.role === role) {
        throw new BadRequestException('La persona ya tiene ese rol.');
      }
      const previous = memberValues(member);
      const link = this.newLink();
      Object.assign(member, {
        role,
        status: CouncilMemberStatus.Pending,
        tokenHash: hashToken(link.token),
        tokenExpiresAt: link.expiresAt,
        respondedAt: null,
      });
      await manager.getRepository(CouncilMember).save(member);
      await this.record(manager, actor, member, {
        action: AuditAction.CouncilMemberRoleChanged,
        previousValues: previous,
        newValues: memberValues(member),
      });
      return this.notifiable(manager, member, link);
    });
    this.notifyAppointed(notifiable);
    return this.queries.view(tenantId, id);
  }

  /** Nuevo enlace (el anterior deja de servir) para un nombramiento aún sin respuesta. */
  async resend(
    tenantId: string,
    id: string,
    actor: AuditActor,
  ): Promise<CouncilMemberView> {
    const notifiable = await this.dataSource.transaction(async (manager) => {
      const member = await this.lockSeated(manager, tenantId, id);
      if (member.status !== CouncilMemberStatus.Pending) {
        throw new ConflictException(
          'La persona ya aceptó el nombramiento; no hay enlace que reenviar.',
        );
      }
      const link = this.newLink();
      member.tokenHash = hashToken(link.token);
      member.tokenExpiresAt = link.expiresAt;
      await manager.getRepository(CouncilMember).save(member);
      await this.record(manager, actor, member, {
        action: AuditAction.CouncilMemberInvitationResent,
        newValues: { expiresAt: link.expiresAt.toISOString() },
      });
      return this.notifiable(manager, member, link);
    });
    this.notifyAppointed(notifiable);
    return this.queries.view(tenantId, id);
  }

  /** Retiro lógico: el nombramiento queda en el historial y libera el cupo. */
  async remove(tenantId: string, id: string, actor: AuditActor): Promise<void> {
    const notifiable = await this.dataSource.transaction(async (manager) => {
      const member = await this.lockSeated(manager, tenantId, id);
      const previous = memberValues(member);
      Object.assign(member, {
        status: CouncilMemberStatus.Removed,
        tokenHash: null,
        tokenExpiresAt: null,
        removedAt: new Date(),
      });
      await manager.getRepository(CouncilMember).save(member);
      await this.record(manager, actor, member, {
        action: AuditAction.CouncilMemberRemoved,
        previousValues: previous,
        newValues: memberValues(member),
      });
      return this.notifiable(manager, member);
    });

    const { member, tenantName } = notifiable;
    this.eventBus.emit('council-member.removed', {
      councilMemberId: member.id,
      email: member.memberEmail,
      memberName: member.memberName,
      tenantName,
      role: member.role,
    });
  }

  private newLink(): AcceptanceLink {
    return {
      token: generateSecureToken(),
      expiresAt: new Date(
        Date.now() + this.options.acceptanceTtlHours * 3_600_000,
      ),
    };
  }

  private async lockSeated(
    manager: EntityManager,
    tenantId: string,
    id: string,
  ): Promise<CouncilMember> {
    const member = await this.queries.findOrFail(tenantId, id, manager, true);
    if (!isSeated(member)) throw new ConflictException(NOT_SEATED);
    return member;
  }

  /** Traduce a 409 los choques con los cupos (también los de peticiones simultáneas). */
  private async seatTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.dataSource.transaction(work);
    } catch (error) {
      if (isUniqueViolation(error, COUNCIL_SINGLE_ROLE_UNIQUE)) {
        throw new ConflictException(
          'Ese rol ya está asignado (o pendiente de aceptación). Retira o cambia primero a quien lo tiene.',
        );
      }
      if (isUniqueViolation(error, COUNCIL_MEMBERSHIP_UNIQUE)) {
        throw new ConflictException(
          'La persona ya hace parte del consejo (o tiene un nombramiento pendiente).',
        );
      }
      throw error;
    }
  }

  private async notifiable(
    manager: EntityManager,
    member: CouncilMember,
    link?: AcceptanceLink,
  ): Promise<Notifiable> {
    const [tenant, property] = await Promise.all([
      manager.getRepository(Tenant).findOneByOrFail({ id: member.tenantId }),
      manager
        .getRepository(Property)
        .findOneByOrFail({ id: member.propertyId }),
    ]);
    return {
      member,
      tenantName: tenant.name,
      propertyLabel: formatUnitLocation(locationSchemeOf(tenant), property),
      link,
    };
  }

  private notifyAppointed({
    member,
    tenantName,
    propertyLabel: label,
    link,
  }: Notifiable): void {
    if (!link) return;
    this.eventBus.emit('council-member.appointed', {
      councilMemberId: member.id,
      email: member.memberEmail,
      memberName: member.memberName,
      tenantName,
      role: member.role,
      propertyLabel: label,
      acceptanceToken: link.token,
      expiresAt: link.expiresAt,
    });
  }

  private record(
    manager: EntityManager,
    { actorUserId, meta }: AuditActor,
    member: CouncilMember,
    entry: {
      action: AuditAction;
      previousValues?: AuditValues;
      newValues?: AuditValues;
    },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId: member.tenantId,
        entityType: AuditEntityType.CouncilMember,
        entityId: member.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}

async function findOwner(
  manager: EntityManager,
  tenantId: string,
  occupantId: string,
): Promise<PropertyOccupant> {
  const owner = await manager.getRepository(PropertyOccupant).findOne({
    where: { tenantId, id: occupantId, relation: PropertyRelation.Owner },
    relations: { membership: { user: true } },
  });
  if (!owner?.membership?.user) throw new BadRequestException(NOT_AN_OWNER);
  return owner;
}
