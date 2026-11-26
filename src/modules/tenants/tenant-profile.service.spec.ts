import type { DataSource } from 'typeorm';
import { AuditAction } from '../audit/audit-action';
import type { AuditService } from '../audit/audit.service';
import { type Tenant, TenantStatus } from './entities/tenant.entity';
import type { TenantLogoStorage } from './tenant-logo';
import { TenantProfileService } from './tenant-profile.service';

const CONTEXT = {
  actorUserId: 'admin-1',
  action: AuditAction.TenantProfileUpdated,
  meta: { ipAddress: '10.0.0.1', userAgent: 'jest' },
};
const LOGO = {
  fileName: 'logo.png',
  body: Buffer.from('png'),
  contentType: 'image/png' as const,
};

const tenant = (overrides: Partial<Tenant> = {}): Tenant =>
  ({
    id: 'tenant-1',
    name: 'Conjunto Los Pinos',
    taxId: '900123456-8',
    logoKey: 'tenants/tenant-1/branding/old.png',
    address: null,
    city: 'Bogotá',
    phone: null,
    contactEmail: null,
    status: TenantStatus.Active,
    ...overrides,
  }) as Tenant;

describe('TenantProfileService', () => {
  const repository = { update: jest.fn() };
  const manager = { getRepository: () => repository };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const audit = { record: jest.fn() };
  const logos = {
    upload: jest.fn(),
    removeQuietly: jest.fn(),
    withUploadRollback: jest.fn(
      (_tenantId: string, _key: string | null, operation: () => unknown) =>
        operation(),
    ),
  };
  const service = new TenantProfileService(
    dataSource as unknown as DataSource,
    audit as unknown as AuditService,
    logos as unknown as TenantLogoStorage,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    logos.upload.mockResolvedValue('tenants/tenant-1/branding/new.png');
  });

  it('persiste y audita solo los campos que cambian', async () => {
    const result = await service.update(
      tenant(),
      {
        fields: {
          name: 'Conjunto Los Pinos',
          address: 'Calle 1 # 2-3',
          city: 'Bogotá',
        },
      },
      CONTEXT,
    );

    expect(repository.update).toHaveBeenCalledWith('tenant-1', {
      address: 'Calle 1 # 2-3',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.TenantProfileUpdated,
        previousValues: { address: null },
        newValues: { address: 'Calle 1 # 2-3' },
      }),
      manager,
    );
    expect(result.address).toBe('Calle 1 # 2-3');
  });

  it('sin cambios no abre transacción', async () => {
    await service.update(tenant(), { fields: { city: 'Bogotá' } }, CONTEXT);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('reemplaza el logo, audita solo si hay logo y borra el anterior tras el commit', async () => {
    await service.update(tenant(), { fields: {}, logo: LOGO }, CONTEXT);

    expect(repository.update).toHaveBeenCalledWith('tenant-1', {
      logoKey: 'tenants/tenant-1/branding/new.png',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        previousValues: { hasLogo: true },
        newValues: { hasLogo: true },
      }),
      manager,
    );
    expect(logos.removeQuietly).toHaveBeenCalledWith(
      'tenant-1',
      'tenants/tenant-1/branding/old.png',
    );
  });

  it('quitar el logo lo deja en null', async () => {
    await service.update(tenant(), { fields: {}, removeLogo: true }, CONTEXT);
    expect(repository.update).toHaveBeenCalledWith('tenant-1', {
      logoKey: null,
    });
  });
});
