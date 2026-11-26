import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import { MembershipStatus } from '../users/entities/membership.entity';
import { PlatformRole, User } from '../users/entities/user.entity';
import { MembershipsService } from '../users/memberships.service';
import { UsersService } from '../users/users.service';
import { AuthScope } from './auth-scope';
import { AuthSessionsService } from './auth-sessions.service';
import { INVALID_EMAIL_CREDENTIALS } from './auth.messages';
import type { AuthPrincipal, IssuedTokens } from './auth.types';
import { CredentialsVerifier } from './credentials-verifier';
import { type LoginResult, toSessionUserView } from './session-user.view';
import { TenantAccessService } from './tenant-access.service';

export interface MembershipView {
  tenantId: string;
  tenantName: string;
  tenantStatus: string;
  membershipStatus: MembershipStatus;
  roles: string[];
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
    private readonly sessions: AuthSessionsService,
    private readonly tenantAccess: TenantAccessService,
    private readonly credentials: CredentialsVerifier,
    private readonly audit: AuditService,
  ) {}

  /**
   * El SUPERADMIN obtiene alcance `global`; el resto, alcance `account`
   * (debe elegir un tenant con `selectTenant` para operar).
   */
  async login(
    email: string,
    password: string,
    meta: RequestMeta,
  ): Promise<LoginResult> {
    const candidate = await this.users.findByEmail(email);
    const user = await this.credentials.verify(candidate, password);
    if (!user) {
      if (candidate && this.isSuperAdmin(candidate)) {
        await this.auditGlobalLogin(AuditAction.LoginFailed, candidate, meta);
      }
      throw new UnauthorizedException(INVALID_EMAIL_CREDENTIALS);
    }

    const scope = this.isSuperAdmin(user)
      ? AuthScope.Global
      : AuthScope.Account;
    if (scope === AuthScope.Global) {
      await this.auditGlobalLogin(AuditAction.LoginSucceeded, user, meta);
    }

    const tokens = await this.sessions.issue({
      userId: user.id,
      scope,
      tenantId: null,
      meta,
    });
    return { tokens, user: toSessionUserView(user) };
  }

  refresh(refreshToken: string, meta: RequestMeta): Promise<IssuedTokens> {
    return this.sessions.rotate(refreshToken, meta);
  }

  logout(principal: AuthPrincipal): Promise<void> {
    return this.sessions.revokeFamily(principal.familyId);
  }

  async listMemberships(userId: string): Promise<MembershipView[]> {
    const memberships = await this.memberships.findForUser(userId);
    return memberships.map((membership) => ({
      tenantId: membership.tenantId,
      tenantName: membership.tenant?.name ?? '',
      tenantStatus: membership.tenant?.status ?? '',
      membershipStatus: membership.status,
      roles: (membership.roles ?? []).map(({ role }) => role),
    }));
  }

  /**
   * Abre una sesión de alcance `tenant` tras validar la membresía activa y el
   * tenant activo. La sesión anterior se cierra: se opera en un tenant a la vez.
   */
  async selectTenant(
    principal: AuthPrincipal,
    tenantId: string,
    meta: RequestMeta,
  ): Promise<IssuedTokens> {
    if (principal.scope === AuthScope.Global) {
      throw new ForbiddenException(
        'El superadministrador opera en el contexto global, no en un conjunto.',
      );
    }
    const context = await this.tenantAccess.resolve(principal.userId, tenantId);
    const expiresAt = await this.sessions.expiryOf(principal.sessionId);

    await this.sessions.revokeFamily(principal.familyId);
    return this.sessions.issue({
      userId: principal.userId,
      scope: AuthScope.Tenant,
      tenantId: context.tenantId,
      meta,
      expiresAt,
    });
  }

  toPrincipalView(principal: AuthPrincipal) {
    return {
      user: {
        id: principal.userId,
        email: principal.email,
        platformRole: principal.platformRole,
      },
      scope: principal.scope,
      tenantId: principal.tenantId,
    };
  }

  private auditGlobalLogin(
    action: AuditAction,
    user: User,
    meta: RequestMeta,
  ): Promise<void> {
    return this.audit.record({
      actorUserId: user.id,
      action,
      entityType: AuditEntityType.User,
      entityId: user.id,
      meta,
    });
  }

  private isSuperAdmin(user: User): boolean {
    return user.platformRole === PlatformRole.SuperAdmin;
  }
}
