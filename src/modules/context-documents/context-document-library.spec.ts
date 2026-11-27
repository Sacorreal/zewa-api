import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditService } from '../audit/audit.service';
import { TenantDocument } from '../tenants/entities/tenant-document.entity';
import { ContextDocumentLibrary } from './context-document-library';
import type { DocumentFileStore } from './document-file-store';

const TENANT_ID = '3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f';
const ACTOR = {
  actorUserId: 'root',
  meta: { ipAddress: null, userAgent: null },
};
const fileNamed = (fileName: string) => ({
  fileName,
  body: Buffer.from(fileName),
  contentType: 'application/octet-stream',
});
const REGULATION = { name: 'Reglamento', ...fileNamed('reglamento.docx') };
const MANUAL = { name: 'Manual de convivencia', ...fileNamed('manual.pdf') };

const stored = {
  id: 'doc-1',
  tenantId: TENANT_ID,
  name: 'Reglamento',
  storageKey: 'k/reglamento.docx',
  fileName: 'reglamento.docx',
  contentType: 'application/octet-stream',
  sizeBytes: 15,
  uploadedById: 'root',
  createdAt: new Date('2026-01-01'),
} as TenantDocument;

describe('ContextDocumentLibrary', () => {
  const repository = {
    find: jest.fn(),
    findOneBy: jest.fn(),
    delete: jest.fn(),
    create: jest.fn((value: object) => ({ ...value })),
    save: jest.fn((value: object | object[]) =>
      Promise.resolve(
        Array.isArray(value)
          ? value.map((item: object, index) => ({
              id: `doc-${index + 1}`,
              createdAt: new Date(),
              ...item,
            }))
          : { ...value },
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
  const files = {
    upload: jest.fn(),
    accessUrl: jest.fn(),
    read: jest.fn(),
    removeQuietly: jest.fn(),
    removeAllQuietly: jest.fn(),
    withUploadRollback: jest.fn(
      async (keys: readonly string[], operation: () => Promise<unknown>) => {
        try {
          return await operation();
        } catch (error) {
          await files.removeAllQuietly([...keys]);
          throw error;
        }
      },
    ),
  };
  const audit = { record: jest.fn() };

  const library = new ContextDocumentLibrary<TenantDocument>(
    dataSource as unknown as DataSource,
    audit as unknown as AuditService,
    {
      entity: TenantDocument,
      owner: { tenantId: TENANT_ID },
      auditTenantId: TENANT_ID,
      audit: {
        entityType: AuditEntityType.TenantDocument,
        added: AuditAction.TenantDocumentAdded,
        updated: AuditAction.TenantDocumentUpdated,
        removed: AuditAction.TenantDocumentRemoved,
      },
      files: files as unknown as DocumentFileStore,
    },
  );

  const recordedAudit = () =>
    audit.record.mock.calls[0] as [Record<string, unknown>, unknown];

  beforeEach(() => {
    jest.clearAllMocks();
    files.upload.mockImplementation(({ fileName }: { fileName: string }) =>
      Promise.resolve({ key: `k/${fileName}`, size: fileName.length }),
    );
    files.accessUrl.mockResolvedValue('https://signed/url');
  });

  describe('uploadAll', () => {
    it('sube cada archivo y conserva su nombre', async () => {
      const uploaded = await library.uploadAll([REGULATION, MANUAL]);

      expect(files.upload).toHaveBeenCalledWith(fileNamed('reglamento.docx'));
      expect(uploaded).toEqual([
        expect.objectContaining({
          name: 'Reglamento',
          storageKey: 'k/reglamento.docx',
        }),
        expect.objectContaining({ name: 'Manual de convivencia' }),
      ]);
    });

    it('si falla un archivo, borra los que ya había subido', async () => {
      files.upload
        .mockResolvedValueOnce({ key: 'k1', size: 1 })
        .mockRejectedValueOnce(new Error('storage caído'));

      await expect(library.uploadAll([REGULATION, MANUAL])).rejects.toThrow(
        'storage caído',
      );
      expect(files.removeAllQuietly).toHaveBeenCalledWith(['k1']);
    });
  });

  describe('add', () => {
    it('registra el documento del dueño y lo audita en la misma transacción', async () => {
      const view = await library.add(REGULATION, ACTOR);

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: TENANT_ID, uploadedById: 'root' }),
      );
      const [entry, usedManager] = recordedAudit();
      expect(usedManager).toBe(manager);
      expect(entry).toMatchObject({
        tenantId: TENANT_ID,
        action: AuditAction.TenantDocumentAdded,
        previousValues: null,
        newValues: { name: 'Reglamento', fileName: 'reglamento.docx' },
      });
      expect(JSON.stringify(entry)).not.toContain('k/reglamento');
      expect(view).toMatchObject({
        name: 'Reglamento',
        url: 'https://signed/url',
      });
    });

    it('si la transacción falla, borra el archivo subido', async () => {
      dataSource.transaction.mockRejectedValueOnce(new Error('bd caída'));

      await expect(library.add(REGULATION, ACTOR)).rejects.toThrow('bd caída');
      expect(files.removeAllQuietly).toHaveBeenCalledWith([
        'k/reglamento.docx',
      ]);
    });
  });

  describe('update', () => {
    beforeEach(() => repository.findOneBy.mockResolvedValue({ ...stored }));

    it('renombra sin tocar el archivo', async () => {
      const view = await library.update(
        'doc-1',
        { name: 'Reglamento 2026' },
        ACTOR,
      );

      expect(repository.findOneBy).toHaveBeenCalledWith({
        tenantId: TENANT_ID,
        id: 'doc-1',
      });
      expect(files.upload).not.toHaveBeenCalled();
      expect(files.removeQuietly).not.toHaveBeenCalled();
      expect(recordedAudit()[0]).toMatchObject({
        action: AuditAction.TenantDocumentUpdated,
        entityId: 'doc-1',
        previousValues: { name: 'Reglamento' },
        newValues: { name: 'Reglamento 2026', fileName: 'reglamento.docx' },
      });
      expect(view.name).toBe('Reglamento 2026');
    });

    it('reemplaza el archivo y borra el anterior tras el commit', async () => {
      const view = await library.update(
        'doc-1',
        { file: fileNamed('reglamento-v2.pdf') },
        ACTOR,
      );

      expect(repository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Reglamento',
          storageKey: 'k/reglamento-v2.pdf',
          fileName: 'reglamento-v2.pdf',
        }),
      );
      expect(files.removeQuietly).toHaveBeenCalledWith('k/reglamento.docx');
      expect(view.fileName).toBe('reglamento-v2.pdf');
    });

    it('si la transacción falla, borra el archivo nuevo y conserva el anterior', async () => {
      dataSource.transaction.mockRejectedValueOnce(new Error('bd caída'));

      await expect(
        library.update('doc-1', { file: fileNamed('nuevo.pdf') }, ACTOR),
      ).rejects.toThrow('bd caída');
      expect(files.removeAllQuietly).toHaveBeenCalledWith(['k/nuevo.pdf']);
      expect(files.removeQuietly).not.toHaveBeenCalled();
    });

    it('rechaza una edición sin nombre ni archivo', async () => {
      await expect(library.update('doc-1', {}, ACTOR)).rejects.toThrow(
        BadRequestException,
      );
      expect(repository.findOneBy).not.toHaveBeenCalled();
    });

    it('responde 404 si el documento no es del dueño', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(
        library.update('doc-de-otro', { file: fileNamed('x.pdf') }, ACTOR),
      ).rejects.toThrow(NotFoundException);
      expect(files.upload).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('borra la fila, audita y elimina el archivo tras el commit', async () => {
      repository.findOneBy.mockResolvedValue(stored);

      await library.remove('doc-1', ACTOR);

      expect(repository.delete).toHaveBeenCalledWith('doc-1');
      expect(recordedAudit()[0]).toMatchObject({
        action: AuditAction.TenantDocumentRemoved,
        previousValues: { name: 'Reglamento' },
        newValues: null,
      });
      expect(files.removeQuietly).toHaveBeenCalledWith(stored.storageKey);
    });

    it('responde 404 si el documento no es del dueño', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(library.remove('doc-de-otro', ACTOR)).rejects.toThrow(
        NotFoundException,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  it('lista solo los documentos del dueño, en orden de carga', async () => {
    repository.find.mockResolvedValue([stored]);

    await expect(library.listViews()).resolves.toEqual([
      expect.objectContaining({ id: 'doc-1', url: 'https://signed/url' }),
    ]);
    expect(repository.find).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  });
});
