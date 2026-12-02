import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { type AuditActor, auditActorOf } from '../audit/audit-actor';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  AuthorizationDenyCode,
  authorizationDenied,
} from '../authorization/authorization-errors';

/** Quien gestiona roles dentro del conjunto, con su propia membresía. */
export interface TenantActor extends AuditActor {
  membershipId: string;
}

export const tenantActorOf = (
  principal: AuthPrincipal,
  { membershipId }: TenantContext,
  meta: RequestMeta,
): TenantActor => ({ ...auditActorOf(principal, meta), membershipId });

export const SELF_MANAGEMENT_FORBIDDEN =
  'No puedes asignarte ni revocarte roles, ni cambiar tu propia vinculación con el conjunto.';

/** Seguridad 12.4: nadie gestiona sus propios roles ni su vinculación. */
export function assertNotSelf(actor: TenantActor, membershipId: string): void {
  if (actor.membershipId === membershipId) {
    throw authorizationDenied(
      AuthorizationDenyCode.SelfManagementForbidden,
      SELF_MANAGEMENT_FORBIDDEN,
    );
  }
}
