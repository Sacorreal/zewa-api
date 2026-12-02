import { todayInColombia } from '../../utils/colombia-date';
import {
  type ProxyAuthorization,
  ProxyAuthorizationScope,
  ProxyAuthorizationStatus,
} from './entities/proxy-authorization.entity';

/** «Programada» y «vencida» salen de la vigencia, como en las asignaciones de roles. */
export type ProxyAuthorizationDisplayStatus =
  'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'REVOKED';

type Validity = Pick<ProxyAuthorization, 'status' | 'validFrom' | 'validUntil'>;

export function proxyDisplayStatus(
  { status, validFrom, validUntil }: Validity,
  today: string = todayInColombia(),
): ProxyAuthorizationDisplayStatus {
  if (status === ProxyAuthorizationStatus.Revoked) return 'REVOKED';
  if (validFrom > today) return 'SCHEDULED';
  if (validUntil < today) return 'EXPIRED';
  return 'ACTIVE';
}

/** `GENERAL` cubre cualquier alcance; los demás, solo el suyo. */
export const coversScope = (
  granted: ProxyAuthorizationScope,
  requested: ProxyAuthorizationScope,
): boolean =>
  granted === ProxyAuthorizationScope.General || granted === requested;

export interface ProxyCheck {
  propertyId: string;
  scope: ProxyAuthorizationScope;
  on: string;
}

/**
 * CA-09: la autorización respalda la operación si está activa, vigente en la
 * fecha, es del mismo inmueble y su alcance cubre el pedido.
 */
export const authorizes = (
  authorization: Validity & Pick<ProxyAuthorization, 'propertyId' | 'scope'>,
  { propertyId, scope, on }: ProxyCheck,
): boolean =>
  proxyDisplayStatus(authorization, on) === 'ACTIVE' &&
  authorization.propertyId === propertyId &&
  coversScope(authorization.scope, scope);
