import { NotFoundException } from '@nestjs/common';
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
const documentNamed = (name: string, fileName: string) => ({
  name,
  fileName,
  body: Buffer.from(fileName),
  contentType: 'application/octet-stream',
});
const REGULATION = documentNamed('Reglamento', 'reglamento.docx');
const MANUAL = documentNamed('Manual de convivencia', 'manual.pdf');

const stored = {
  id: 'doc-1',
  tenantId: TENANT_ID,
  name: 'Reglamento',
  storageKey: `tenants/${TENANT_ID}/documents/reglamento.docx`,
  fileName: 'reglamento.docx',
  contentType: 'application/octet-stream',
  sizeBytes: 15,
  uploadedById: 'root',
  createdAt: new Date('2026-01-01'),
} as TenantDocument;

describe('TenantDocumentsService', () => {
  const repository = {
    find: jest.fn(),
    findOneBy: jest.fn(),
    delete: jest.fn(),
    create: jest.fn((value: object) => ({ ...value })),
    save: jest.fn((values: object[]) =>
      Promise.resolve(
        values.map((value, index) => ({
          id: `doc-${index + 1}`,
          createdAt: new Date(),
          ...value,
        })),
      ),
    ),
  };
  const manager = { getRepository: () => repository };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const storage = {
    upload: jest.fn(),
    getAccessUrl: jest.fn(),
    removeQuietly: jest.fn(),
    removeAllQuietly: jest.fn(),
    withUploadRollback: jest.fn(
      async (
        tenantId: string,
        keys: string[],
        operation: () => Promise<unknown>,
      ) => {
        try {
          return await operation();
        } catch (error) {
          await storage.removeAllQuietly(tenantId, [...keys]);
          throw error;
        }
      },
    ),
  };
  const audit = { record: jest.fn() };

  const service = new TenantDocumentsService(
    repository as never,
    dataSource as unknown as DataSource,
    storage as unknown as StorageService,
    audit as unknown as AuditService,
  );

  const recordedAudit = () =>
    audit.record.mock.calls[0] as [Record<string, unknown>, unknown];

  beforeEach(() => {
    jest.clearAllMocks();
    storage.upload.mockImplementation(({ fileName }: { fileName: string }) =>
      Promise.resolve({
        key: `tenants/${TENANT_ID}/documents/${fileName}`,
        size: fileName.length,
      }),
    );
    storage.getAccessUrl.mockResolvedValue('https://signed/url');
  });

  describe('uploadAll', () => {
    it('sube cada archivo privado en la categoría documents con su nombre', async () => {
      const uploaded = await service.uploadAll(TENANT_ID, [REGULATION, MANUAL]);

      expect(storage.upload).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT_ID,
          category: 'documents',
          visibility: 'private',
          fileName: 'reglamento.docx',
        }),
      );
      expect(uploaded.map(({ name }) => name)).toEqual([
        'Reglamento',
        'Manual de convivencia',
      ]);
    });

    it('si falla un archivo, borra los que ya había subido', async () => {
      storage.upload
        .mockResolvedValueOnce({ key: 'k1', size: 1 })
        .mockRejectedValueOnce(new Error('storage caído'));

      await expect(
        service.uploadAll(TENANT_ID, [REGULATION, MANUAL]),
      ).rejects.toThrow('storage caído');
      expect(storage.removeAllQuietly).toHaveBeenCalledWith(TENANT_ID, ['k1']);
    });
  });

  describe('add', () => {
    it('registra el documento y lo audita en la misma transacción', async () => {
      const view = await service.add(TENANT_ID, REGULATION, ACTOR);

      const [entry, usedManager] = recordedAudit();
      expect(usedManager).toBe(manager);
      expect(entry).toMatchObject({
        action: AuditAction.TenantDocumentAdded,
        newValues: { name: 'Reglamento', fileName: 'reglamento.docx' },
      });
      expect(view).toMatchObject({
        name: 'Reglamento',
        url: 'https://signed/url',
      });
    });

    it('si la transacción falla, borra el archivo subido', async () => {
      dataSource.transaction.mockRejectedValueOnce(new Error('bd caída'));

      await expect(service.add(TENANT_ID, REGULATION, ACTOR)).rejects.toThrow(
        'bd caída',
      );
      expect(storage.removeAllQuietly).toHaveBeenCalledWith(TENANT_ID, [
        `tenants/${TENANT_ID}/documents/reglamento.docx`,
      ]);
    });
  });

  describe('remove', () => {
    it('busca el documento dentro del tenant y borra el archivo tras el commit', async () => {
      repository.findOneBy.mockResolvedValue(stored);

      await service.remove(TENANT_ID, 'doc-1', ACTOR);

      expect(repository.findOneBy).toHaveBeenCalledWith({
        id: 'doc-1',
        tenantId: TENANT_ID,
      });
      expect(repository.delete).toHaveBeenCalledWith('doc-1');
      expect(recordedAudit()[0]).toMatchObject({
        action: AuditAction.TenantDocumentRemoved,
        previousValues: { name: 'Reglamento' },
        newValues: null,
      });
      expect(storage.removeQuietly).toHaveBeenCalledWith(
        TENANT_ID,
        stored.storageKey,
      );
    });

    it('responde 404 si el documento no es del tenant', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(
        service.remove(TENANT_ID, 'doc-de-otro', ACTOR),
      ).rejects.toThrow(NotFoundException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });
});
