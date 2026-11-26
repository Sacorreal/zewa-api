import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MembershipRoleName } from '../../users/entities/membership-role.entity';
import type { AuthenticatedRequest, TenantContext } from '../auth.types';
import { RequireMembershipRole } from '../decorators/auth.decorators';
import { MembershipRoleGuard } from './membership-role.guard';

class Endpoints {
  @RequireMembershipRole(MembershipRoleName.Administrador)
  administration() {}

  open() {}
}

const tenantContext = (roles: MembershipRoleName[]): TenantContext => ({
  tenantId: 'tenant-1',
  membershipId: 'membership-1',
  roles,
});

function contextFor(
  handler: keyof Endpoints,
  request: Partial<AuthenticatedRequest>,
): ExecutionContext {
  return {
    // Solo se usa como clave de metadatos, nunca se invoca.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    getHandler: () => Endpoints.prototype[handler],
    getClass: () => Endpoints,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('MembershipRoleGuard', () => {
  const guard = new MembershipRoleGuard(new Reflector());

  it('deja pasar los endpoints sin rol requerido', () => {
    expect(guard.canActivate(contextFor('open', {}))).toBe(true);
  });

  it('admite a quien tiene el rol en el conjunto de la sesión', () => {
    const request = {
      tenantContext: tenantContext([
        MembershipRoleName.Propietario,
        MembershipRoleName.Administrador,
      ]),
    };
    expect(guard.canActivate(contextFor('administration', request))).toBe(true);
  });

  it('rechaza a un residente o propietario', () => {
    const request = {
      tenantContext: tenantContext([MembershipRoleName.Propietario]),
    };
    expect(() =>
      guard.canActivate(contextFor('administration', request)),
    ).toThrow(ForbiddenException);
  });

  it('rechaza si no hay contexto de conjunto', () => {
    expect(() => guard.canActivate(contextFor('administration', {}))).toThrow(
      ForbiddenException,
    );
  });
});
