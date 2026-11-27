import type { DataSource } from 'typeorm';
import type { StorageService } from '../../shared/storage';
import { AuditAction } from '../audit/audit-action';
import type { AuditService } from '../audit/audit.service';
import type { TenantDocument } from './entities/tenant-document.entity';
import { TenantDocumentsService } from './tenant-documents.service';

const TENANT_ID = '3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f';
const ACTOR = {
  actorUserId: 'root',
  meta: { ipAddress: null, userAgent: null },
};
const REGULATION = {
  name: 'Reglamento',
  fileName: 'reglamento.docx',
  body: Buffer.from('reglamento'),
  contentType: 'application/octet-stream',
};

/** El CRUD está probado en `ContextDocumentLibrary`; aquí, el ámbito del tenant. */
describe('TenantDocumentsService', () => {
  const repository = {
    find: jest.fn(),
    findOneBy: jest.fn(),
    create: jest.fn((value: object) => ({ ...value })),
    save: jest.fn((values: object[]) =>
      Promise.resolve(
        values.map((value) => ({
          id: 'doc-1',
          createdAt: new Date(),
          ...value,
        })),
      ),
    ),
  };
  const manager = { getRepository: () => repository };
  const dataSource = {
    getRepository: () => repository,
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const storage = {
    upload: jest.fn(),
    getAccessUrl: jest.fn(),
    read: jest.fn(),
    withUploadRollback: jest.fn(
      (_tenantId: string, _keys: string[], operation: () => Promise<unknown>) =>
        operation(),
    ),
  };
  const audit = { record: jest.fn() };

  const service = new TenantDocumentsService(
    dataSource as unknown as DataSource,
    storage as unknown as StorageService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    storage.upload.mockResolvedValue({
      key: `tenants/${TENANT_ID}/documents/reglamento.docx`,
      size: 10,
    });
    storage.getAccessUrl.mockResolvedValue('https://signed/url');
  });

  it('sube los archivos privados en la categoría documents del tenant', async () => {
    await service.add(TENANT_ID, REGULATION, ACTOR);

    expect(storage.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT_ID,
        category: 'documents',
        visibility: 'private',
        fileName: 'reglamento.docx',
      }),
    );
    expect(storage.getAccessUrl).toHaveBeenCalledWith(
      TENANT_ID,
      `tenants/${TENANT_ID}/documents/reglamento.docx`,
      'private',
    );
  });

  it('registra con el tenant y audita con su tenantId', async () => {
    await service.add(TENANT_ID, REGULATION, ACTOR);

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT_ID }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT_ID,
        action: AuditAction.TenantDocumentAdded,
      }),
      manager,
    );
  });

  it('filtra por tenant al listar y lee el archivo dentro de su carpeta', async () => {
    const document = {
      tenantId: TENANT_ID,
      storageKey: `tenants/${TENANT_ID}/documents/a.pdf`,
    } as TenantDocument;
    repository.find.mockResolvedValue([document]);

    await service.list(TENANT_ID);
    await service.read(document);

    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: TENANT_ID } }),
    );
    expect(storage.read).toHaveBeenCalledWith(TENANT_ID, document.storageKey);
  });
});
