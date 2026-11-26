import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import type { AuthPrincipal } from '../auth/auth.types';

/** Quién hace un cambio y desde dónde, para registrarlo en la auditoría. */
export interface AuditActor {
  actorUserId: string;
  meta: RequestMeta;
}

export const auditActorOf = (
  principal: AuthPrincipal,
  meta: RequestMeta,
): AuditActor => ({ actorUserId: principal.userId, meta });
