import { ForbiddenException } from '@nestjs/common';
import type { EffectiveAuthorizationService } from '../authorization/effective-authorization.service';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import type { MembershipsService } from '../users/memberships.service';
import { TenantAccessService } from './tenant-access.service';

describe('TenantAccessService', () => {
  const findOperable = jest.fn();
  const forMembership = jest.fn();
  const service = new TenantAccessService(
    { findOperable } as unknown as MembershipsService,
    { forMembership } as unknown as EffectiveAuthorizationService,
  );

  afterEach(() => {
    findOperable.mockReset();
    forMembership.mockReset();
  });

  it('resuelve el contexto con los roles vigentes y sus capacidades', async () => {
    findOperable.mockResolvedValue({
      id: 'membership-1',
      tenantId: 'tenant-1',
    });
    forMembership.mockResolvedValue({
      roles: [MembershipRoleName.Administrador],
      capabilities: ['census.view'],
    });

    await expect(service.resolve('user-1', 'tenant-1')).resolves.toEqual({
      tenantId: 'tenant-1',
      membershipId: 'membership-1',
      roles: [MembershipRoleName.Administrador],
      capabilities: ['census.view'],
    });
    expect(forMembership).toHaveBeenCalledWith('membership-1');
  });

  it('bloquea si el tenant está suspendido o la membresía no está activa', async () => {
    // findOperable solo devuelve membresías ACTIVE de tenants ACTIVE.
    findOperable.mockResolvedValue(null);
    await expect(service.resolve('user-1', 'tenant-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('bloquea si ya no le queda ningún rol vigente', async () => {
    findOperable.mockResolvedValue({
      id: 'membership-1',
      tenantId: 'tenant-1',
    });
    forMembership.mockResolvedValue({ roles: [], capabilities: [] });
    await expect(service.resolve('user-1', 'tenant-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('bloquea si la sesión no tiene tenant', async () => {
    await expect(service.resolve('user-1', null)).rejects.toThrow(
      ForbiddenException,
    );
    expect(findOperable).not.toHaveBeenCalled();
  });
});
