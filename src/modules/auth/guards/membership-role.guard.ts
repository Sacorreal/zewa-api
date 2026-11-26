import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { MembershipRoleName } from '../../users/entities/membership-role.entity';
import type { AuthenticatedRequest } from '../auth.types';
import { REQUIRED_MEMBERSHIP_ROLES_KEY } from '../decorators/auth.decorators';

/**
 * Autorización por rol dentro del conjunto. Corre después de `ScopeGuard`,
 * así que los roles salen de la membresía revalidada en esta petición.
 */
@Injectable()
export class MembershipRoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<
      MembershipRoleName[] | undefined
    >(REQUIRED_MEMBERSHIP_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles?.length) return true;

    const { tenantContext } = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();
    const allowed = tenantContext?.roles.some((role) =>
      requiredRoles.includes(role),
    );
    if (!allowed) {
      throw new ForbiddenException('No tienes permiso para esta operación.');
    }
    return true;
  }
}
