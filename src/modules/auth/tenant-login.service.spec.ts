import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuditAction } from '../audit/audit-action';
import type { AuditService } from '../audit/audit.service';
import type { Tenant } from '../tenants/entities/tenant.entity';
import {
  MembershipRoleName,
  RESIDENT_ROLES,
} from '../users/entities/membership-role.entity';
import type { Membership } from '../users/entities/membership.entity';
import type { User } from '../users/entities/user.entity';
import type { MembershipsService } from '../users/memberships.service';
import type { UsersService } from '../users/users.service';
import { AuthScope } from './auth-scope';
import type { AuthSessionsService } from './auth-sessions.service';
import type { CredentialsVerifier } from './credentials-verifier';
import { TenantLoginService } from './tenant-login.service';

const META = { ipAddress: '10.0.0.1', userAgent: 'jest' };
const TOKENS = { accessToken: 'jwt', refreshToken: 'opaque' };
const ADMIN = { id: 'admin-1', email: 'admin@pinos.co' } as User;
const RESIDENT = { id: 'res-1', email: 'res@pinos.co' } as User;

const membershipIn = (tenantId: string, user: User): Membership =>
  ({
    userId: user.id,
    tenantId,
    user,
    tenant: { id: tenantId, name: `Conjunto ${tenantId}` } as Tenant,
  }) as Membership;

describe('TenantLoginService', () => {
  const users = { findByEmail: jest.fn() };
  const memberships = {
    findOperableByTenantTaxId: jest.fn(),
    findOperableForUserWithRoles: jest.fn(),
  };
  const sessions = { issue: jest.fn() };
  const credentials = { verify: jest.fn(), verifyAny: jest.fn() };
  const audit = { record: jest.fn() };

  const service = new TenantLoginService(
    users as unknown as UsersService,
    memberships as unknown as MembershipsService,
    sessions as unknown as AuthSessionsService,
    credentials as unknown as CredentialsVerifier,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    sessions.issue.mockResolvedValue(TOKENS);
  });

  describe('loginAsAdministrator', () => {
    it.each(['900.123.456-8', '900123456', '900123456-8'])(
      'normaliza el NIT %p y abre una sesión del conjunto',
      async (nit) => {
        memberships.findOperableByTenantTaxId.mockResolvedValue([
          membershipIn('tenant-a', ADMIN),
        ]);
        credentials.verifyAny.mockResolvedValue(ADMIN);

        const result = await service.loginAsAdministrator(nit, 'clave', META);

        expect(memberships.findOperableByTenantTaxId).toHaveBeenCalledWith(
          '900123456-8',
          MembershipRoleName.Administrador,
        );
        expect(sessions.issue).toHaveBeenCalledWith({
          userId: ADMIN.id,
          scope: AuthScope.Tenant,
          tenantId: 'tenant-a',
          meta: META,
        });
        expect(result.tenant).toEqual({
          id: 'tenant-a',
          name: 'Conjunto tenant-a',
        });
        expect(audit.record).toHaveBeenCalledWith(
          expect.objectContaining({
            action: AuditAction.LoginSucceeded,
            tenantId: 'tenant-a',
          }),
        );
      },
    );

    it('contraseña incorrecta: 401 genérico, auditado y sin sesión', async () => {
      memberships.findOperableByTenantTaxId.mockResolvedValue([
        membershipIn('tenant-a', ADMIN),
      ]);
      credentials.verifyAny.mockResolvedValue(null);

      await expect(
        service.loginAsAdministrator('900123456-8', 'mala', META),
      ).rejects.toThrow(
        new UnauthorizedException('NIT o contraseña incorrectos.'),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.LoginFailed,
          actorUserId: null,
        }),
      );
      expect(sessions.issue).not.toHaveBeenCalled();
    });

    it('conjunto inexistente o no activo: mismo 401 y verificación de tiempo constante', async () => {
      memberships.findOperableByTenantTaxId.mockResolvedValue([]);
      credentials.verifyAny.mockResolvedValue(null);

      await expect(
        service.loginAsAdministrator('900123456-8', 'clave', META),
      ).rejects.toThrow('NIT o contraseña incorrectos.');
      expect(credentials.verifyAny).toHaveBeenCalledWith([], 'clave');
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('loginAsResident', () => {
    beforeEach(() => {
      users.findByEmail.mockResolvedValue(RESIDENT);
      credentials.verify.mockResolvedValue(RESIDENT);
    });

    it('con un solo conjunto entra directo con alcance tenant', async () => {
      memberships.findOperableForUserWithRoles.mockResolvedValue([
        membershipIn('tenant-a', RESIDENT),
      ]);

      const result = await service.loginAsResident(
        RESIDENT.email,
        'clave',
        META,
      );

      expect(memberships.findOperableForUserWithRoles).toHaveBeenCalledWith(
        RESIDENT.id,
        RESIDENT_ROLES,
      );
      expect(sessions.issue).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: AuthScope.Tenant,
          tenantId: 'tenant-a',
        }),
      );
      expect(result.tenant?.id).toBe('tenant-a');
    });

    it('con varios conjuntos abre una sesión de cuenta para elegir', async () => {
      memberships.findOperableForUserWithRoles.mockResolvedValue([
        membershipIn('tenant-a', RESIDENT),
        membershipIn('tenant-b', RESIDENT),
      ]);

      const result = await service.loginAsResident(
        RESIDENT.email,
        'clave',
        META,
      );

      expect(sessions.issue).toHaveBeenCalledWith(
        expect.objectContaining({ scope: AuthScope.Account, tenantId: null }),
      );
      expect(result.tenant).toBeNull();
      expect(result.tenants.map(({ id }) => id)).toEqual([
        'tenant-a',
        'tenant-b',
      ]);
    });

    it('sin rol de residente o propietario responde 403', async () => {
      memberships.findOperableForUserWithRoles.mockResolvedValue([]);

      await expect(
        service.loginAsResident(RESIDENT.email, 'clave', META),
      ).rejects.toThrow(ForbiddenException);
      expect(sessions.issue).not.toHaveBeenCalled();
    });

    it('credenciales inválidas: 401 genérico', async () => {
      credentials.verify.mockResolvedValue(null);

      await expect(
        service.loginAsResident(RESIDENT.email, 'mala', META),
      ).rejects.toThrow(
        new UnauthorizedException('Correo o contraseña incorrectos.'),
      );
    });
  });
});
