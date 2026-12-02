import { SetMetadata } from '@nestjs/common';
import type { CapabilityKey } from '../capability-keys';

export const REQUIRED_CAPABILITIES_KEY = 'authorization:requiredCapabilities';

/**
 * Exige alguna de las capacidades en el conjunto de la sesión (OR). Va junto
 * a `@RequireScope(AuthScope.Tenant)`, que resuelve la membresía. La del
 * método reemplaza a la de la clase.
 */
export const RequireCapability = (...capabilities: CapabilityKey[]) =>
  SetMetadata(REQUIRED_CAPABILITIES_KEY, capabilities);
