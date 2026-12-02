import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../../auth/auth.types';
import {
  AuthorizationDenyCode,
  authorizationDenied,
} from '../authorization-errors';
import type { CapabilityKey } from '../capability-keys';
import { REQUIRED_CAPABILITIES_KEY } from '../decorators/require-capability.decorator';

export const CAPABILITY_DENIED_MESSAGE =
  'No tienes permiso para esta operación.';

/**
 * Autorización por capacidades dentro del conjunto. Corre después de
 * `ScopeGuard`, así que las capacidades salen de la membresía revalidada en
 * esta petición. Sin `@RequireCapability`, no evalúa nada.
 */
@Injectable()
export class CapabilityGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<
      CapabilityKey[] | undefined
    >(REQUIRED_CAPABILITIES_KEY, [context.getHandler(), context.getClass()]);
    if (!required?.length) return true;

    const { tenantContext } = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();
    const granted = tenantContext?.capabilities ?? [];
    if (!required.some((capability) => granted.includes(capability))) {
      throw authorizationDenied(
        AuthorizationDenyCode.CapabilityDenied,
        CAPABILITY_DENIED_MESSAGE,
      );
    }
    return true;
  }
}
