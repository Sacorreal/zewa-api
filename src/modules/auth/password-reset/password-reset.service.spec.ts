import { BadRequestException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { EventBusService } from '../../../shared/events';
import type { PasswordHasher } from '../../../shared/security/password-hasher';
import { hashToken } from '../../../utils/crypto/secure-token';
import { AuditAction } from '../../audit/audit-action';
import type { AuditService } from '../../audit/audit.service';
import type { Tenant } from '../../tenants/entities/tenant.entity';
import {
  MembershipRoleName,
  RESIDENT_ROLES,
} from '../../users/entities/membership-role.entity';
import type { Membership } from '../../users/entities/membership.entity';
import {
  PlatformRole,
  User,
  UserStatus,
} from '../../users/entities/user.entity';
import type { MembershipsService } from '../../users/memberships.service';
import type { UsersService } from '../../users/users.service';
import type { AuthSessionsService } from '../auth-sessions.service';
import {
  PasswordResetAudience,
  PasswordResetToken,
} from './entities/password-reset-token.entity';
import { PasswordResetService } from './password-reset.service';

const META = { ipAddress: '10.0.0.1', userAgent: 'jest' };
const TENANT = { id: 'tenant-a', name: 'Conjunto Los Pinos' } as Tenant;

const activeUser = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-1',
    email: 'ana.perez@pinos.co',
    passwordHash: 'argon-hash',
    status: UserStatus.Active,
    platformRole: null,
    ...overrides,
  }) as User;

const membershipOf = (user: User): Membership =>
  ({ userId: user.id, user, tenant: TENANT }) as Membership;

describe('PasswordResetService', () => {
  const resetRepository = {
    existsBy: jest.fn(),
    update: jest.fn(),
    create: jest.fn((values: Partial<PasswordResetToken>) => values),
    save: jest.fn((values: Partial<PasswordResetToken>) =>
      Promise.resolve({ id: 'reset-1', ...values }),
    ),
    findOne: jest.fn(),
  };
  const userRepository = { findOne: jest.fn(), findOneBy: jest.fn() };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === User ? userRepository : resetRepository,
  };
  const dataSource = {
    manager,
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  };
  const users = { findByEmail: jest.fn(), changePassword: jest.fn() };
  const memberships = {
    findOperableByTenantTaxId: jest.fn(),
    findOperableForUserWithRoles: jest.fn(),
  };
  const sessions = { revokeAllForUser: jest.fn() };
  const passwordHasher = { hash: jest.fn() };
  const eventBus = { emit: jest.fn() };
  const audit = { record: jest.fn() };

  const service = new PasswordResetService(
    resetRepository as unknown as Repository<PasswordResetToken>,
    dataSource as unknown as DataSource,
    users as unknown as UsersService,
    memberships as unknown as MembershipsService,
    sessions as unknown as AuthSessionsService,
    passwordHasher as unknown as PasswordHasher,
    eventBus as unknown as EventBusService,
    audit as unknown as AuditService,
    { ttlMinutes: 30, resendCooldownSeconds: 120 },
  );

  beforeEach(() => {
    jest.clearAllMocks();
    resetRepository.existsBy.mockResolvedValue(false);
  });

  describe('requestForAdministrator', () => {
    it('emite un enlace al administrador del conjunto del NIT normalizado', async () => {
      const admin = activeUser();
      memberships.findOperableByTenantTaxId.mockResolvedValue([
        membershipOf(admin),
      ]);

      await service.requestForAdministrator('900.123.456-8', META);

      expect(memberships.findOperableByTenantTaxId).toHaveBeenCalledWith(
        '900123456-8',
        MembershipRoleName.Administrador,
      );
      const [event, payload] = eventBus.emit.mock.calls[0] as [
        string,
        { resetToken: string; audience: string; tenantName: string },
      ];
      expect(event).toBe('password-reset.requested');
      expect(payload).toMatchObject({
        email: admin.email,
        audience: PasswordResetAudience.Administrator,
        tenantName: TENANT.name,
      });
      expect(resetRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ tokenHash: hashToken(payload.resetToken) }),
      );
      expect(JSON.stringify(resetRepository.save.mock.calls)).not.toContain(
        payload.resetToken,
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.PasswordResetRequested,
          tenantId: TENANT.id,
        }),
        manager,
      );
    });

    it('revoca los enlaces pendientes antes de emitir uno nuevo', async () => {
      memberships.findOperableByTenantTaxId.mockResolvedValue([
        membershipOf(activeUser()),
      ]);

      await service.requestForAdministrator('900123456-8', META);

      expect(resetRepository.update).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1' }),
        { revokedAt: expect.any(Date) as Date },
      );
    });

    it('un NIT inválido no consulta ni envía nada', async () => {
      await service.requestForAdministrator('123', META);

      expect(memberships.findOperableByTenantTaxId).not.toHaveBeenCalled();
      expect(eventBus.emit).not.toHaveBeenCalled();
    });
  });

  describe('requestForResident', () => {
    it('emite el enlace con el conjunto cuando solo hay uno', async () => {
      const resident = activeUser();
      users.findByEmail.mockResolvedValue(resident);
      memberships.findOperableForUserWithRoles.mockResolvedValue([
        membershipOf(resident),
      ]);

      await service.requestForResident(resident.email, META);

      expect(memberships.findOperableForUserWithRoles).toHaveBeenCalledWith(
        resident.id,
        RESIDENT_ROLES,
      );
      expect(eventBus.emit).toHaveBeenCalledWith(
        'password-reset.requested',
        expect.objectContaining({
          audience: PasswordResetAudience.Resident,
          tenantName: TENANT.name,
        }),
      );
    });

    it('correo desconocido: no emite nada', async () => {
      users.findByEmail.mockResolvedValue(null);

      await service.requestForResident('nadie@pinos.co', META);

      expect(eventBus.emit).not.toHaveBeenCalled();
      expect(resetRepository.save).not.toHaveBeenCalled();
    });

    it('sin acceso de residente o propietario: no emite nada', async () => {
      users.findByEmail.mockResolvedValue(activeUser());
      memberships.findOperableForUserWithRoles.mockResolvedValue([]);

      await service.requestForResident('ana.perez@pinos.co', META);

      expect(eventBus.emit).not.toHaveBeenCalled();
    });

    it.each([
      ['SUPERADMIN', activeUser({ platformRole: PlatformRole.SuperAdmin })],
      ['pendiente', activeUser({ status: UserStatus.PendingActivation })],
      ['sin contraseña', activeUser({ passwordHash: null })],
    ])('cuenta no elegible (%s): no emite nada', async (_, user) => {
      users.findByEmail.mockResolvedValue(user);
      memberships.findOperableForUserWithRoles.mockResolvedValue([
        membershipOf(user),
      ]);

      await service.requestForResident(user.email, META);

      expect(eventBus.emit).not.toHaveBeenCalled();
    });

    it('dentro de la espera mínima no envía otro correo', async () => {
      const resident = activeUser();
      users.findByEmail.mockResolvedValue(resident);
      memberships.findOperableForUserWithRoles.mockResolvedValue([
        membershipOf(resident),
      ]);
      resetRepository.existsBy.mockResolvedValue(true);

      await service.requestForResident(resident.email, META);

      expect(resetRepository.save).not.toHaveBeenCalled();
      expect(eventBus.emit).not.toHaveBeenCalled();
    });
  });

  describe('validate', () => {
    it('devuelve el correo enmascarado y el acceso del enlace', async () => {
      const expiresAt = new Date(Date.now() + 60_000);
      resetRepository.findOne.mockResolvedValue({
        id: 'reset-1',
        userId: 'user-1',
        audience: PasswordResetAudience.Resident,
        expiresAt,
        usedAt: null,
        revokedAt: null,
      });
      userRepository.findOneBy.mockResolvedValue(activeUser());

      await expect(service.validate('token')).resolves.toEqual({
        email: 'a•••z@pinos.co',
        expiresAt,
        audience: PasswordResetAudience.Resident,
      });
    });

    it('rechaza un token desconocido', async () => {
      resetRepository.findOne.mockResolvedValue(null);

      await expect(service.validate('token')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('confirm', () => {
    it('cambia la contraseña, marca el enlace usado y cierra las sesiones', async () => {
      resetRepository.findOne.mockResolvedValue({
        id: 'reset-1',
        userId: 'user-1',
        audience: PasswordResetAudience.Administrator,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
        revokedAt: null,
      });
      userRepository.findOneBy.mockResolvedValue(activeUser());
      passwordHasher.hash.mockResolvedValue('nuevo-hash');

      const result = await service.confirm('token', 'clave-nueva-123', META);

      expect(result).toEqual({ audience: PasswordResetAudience.Administrator });
      expect(users.changePassword).toHaveBeenCalledWith(
        'user-1',
        'nuevo-hash',
        manager,
      );
      expect(resetRepository.update).toHaveBeenCalledWith('reset-1', {
        usedAt: expect.any(Date) as Date,
      });
      expect(sessions.revokeAllForUser).toHaveBeenCalledWith('user-1', manager);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.PasswordResetCompleted,
        }),
        manager,
      );
    });

    it('rechaza un enlace ya usado sin tocar la contraseña', async () => {
      resetRepository.findOne.mockResolvedValue({
        id: 'reset-1',
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: new Date(),
        revokedAt: null,
      });

      await expect(
        service.confirm('token', 'clave-nueva-123', META),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(users.changePassword).not.toHaveBeenCalled();
    });
  });
});
