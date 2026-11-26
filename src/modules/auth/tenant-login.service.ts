import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { parseNit } from '../../utils/nit';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import type { Tenant } from '../tenants/entities/tenant.entity';
import {
  MembershipRoleName,
  RESIDENT_ROLES,
} from '../users/entities/membership-role.entity';
import type { Membership } from '../users/entities/membership.entity';
import type { User } from '../users/entities/user.entity';
import { MembershipsService } from '../users/memberships.service';
import { UsersService } from '../users/users.service';
import { AuthScope } from './auth-scope';
import { AuthSessionsService } from './auth-sessions.service';
import {
  INVALID_EMAIL_CREDENTIALS,
  INVALID_NIT_CREDENTIALS,
  NO_RESIDENT_ACCESS,
} from './auth.messages';
import { CredentialsVerifier } from './credentials-verifier';
import { type LoginResult, toSessionUserView } from './session-user.view';

export interface TenantOptionView {
  id: string;
  name: string;
}

/**
 * `tenant` es el conjunto de la sesión emitida (alcance `tenant`); si es
 * `null`, la sesión es de alcance `account` y hay que elegir entre `tenants`.
 */
export interface TenantLoginResult extends LoginResult {
  tenant: TenantOptionView | null;
  tenants: TenantOptionView[];
}

/** Accesos de los usuarios de un conjunto (administrador, residentes y propietarios). */
@Injectable()
export class TenantLoginService {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
    private readonly sessions: AuthSessionsService,
    private readonly credentials: CredentialsVerifier,
    private readonly audit: AuditService,
  ) {}

  /** El NIT identifica el conjunto; la contraseña, a su administrador. */
  async loginAsAdministrator(
    nit: string,
    password: string,
    meta: RequestMeta,
  ): Promise<TenantLoginResult> {
    const memberships = await this.findAdministratorMemberships(nit);
    const user = await this.credentials.verifyAny(
      memberships.map(({ user }) => user as User),
      password,
    );
    const membership = memberships.find(({ userId }) => userId === user?.id);

    if (!user || !membership) {
      await this.auditAdministratorLogin(
        AuditAction.LoginFailed,
        memberships[0],
        meta,
      );
      throw new UnauthorizedException(INVALID_NIT_CREDENTIALS);
    }

    await this.auditAdministratorLogin(
      AuditAction.LoginSucceeded,
      membership,
      meta,
    );
    const tenant = toTenantOption(membership.tenant as Tenant);
    return this.openTenantSession(user, tenant, [tenant], meta);
  }

  /**
   * Con un solo conjunto se entra directo a él; con varios, la sesión queda
   * en alcance `account` para elegir con `POST /auth/tenant-session`.
   */
  async loginAsResident(
    email: string,
    password: string,
    meta: RequestMeta,
  ): Promise<TenantLoginResult> {
    const user = await this.credentials.verify(
      await this.users.findByEmail(email),
      password,
    );
    if (!user) throw new UnauthorizedException(INVALID_EMAIL_CREDENTIALS);

    const memberships = await this.memberships.findOperableForUserWithRoles(
      user.id,
      RESIDENT_ROLES,
    );
    const tenants = memberships.map(({ tenant }) =>
      toTenantOption(tenant as Tenant),
    );
    if (tenants.length === 0) throw new ForbiddenException(NO_RESIDENT_ACCESS);
    if (tenants.length === 1) {
      return this.openTenantSession(user, tenants[0], tenants, meta);
    }

    const tokens = await this.sessions.issue({
      userId: user.id,
      scope: AuthScope.Account,
      tenantId: null,
      meta,
    });
    return { tokens, user: toSessionUserView(user), tenant: null, tenants };
  }

  private findAdministratorMemberships(nit: string): Promise<Membership[]> {
    const parsed = parseNit(nit);
    if (!parsed.valid) return Promise.resolve([]);
    return this.memberships.findOperableByTenantTaxId(
      parsed.normalized,
      MembershipRoleName.Administrador,
    );
  }

  private async openTenantSession(
    user: User,
    tenant: TenantOptionView,
    tenants: TenantOptionView[],
    meta: RequestMeta,
  ): Promise<TenantLoginResult> {
    const tokens = await this.sessions.issue({
      userId: user.id,
      scope: AuthScope.Tenant,
      tenantId: tenant.id,
      meta,
    });
    return { tokens, user: toSessionUserView(user), tenant, tenants };
  }

  /** Sin conjunto identificado no hay a quién atribuir el intento. */
  private async auditAdministratorLogin(
    action: AuditAction,
    membership: Membership | undefined,
    meta: RequestMeta,
  ): Promise<void> {
    if (!membership) return;
    await this.audit.record({
      actorUserId:
        action === AuditAction.LoginSucceeded ? membership.userId : null,
      tenantId: membership.tenantId,
      action,
      entityType: AuditEntityType.Tenant,
      entityId: membership.tenantId,
      meta,
    });
  }
}

function toTenantOption(tenant: Tenant): TenantOptionView {
  return { id: tenant.id, name: tenant.name };
}
