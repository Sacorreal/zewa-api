import { StorageProvider } from './contracts/storage-provider';
import type { PutObjectInput, StorageOptions } from './contracts/storage.types';
import { StorageKeyError } from './storage.errors';
import { StorageService } from './storage.service';

const TENANT_ID = '3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f';
const OTHER_TENANT_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const PUBLIC_BASE_URL = 'https://cdn.zewa.co';

class FakeStorageProvider extends StorageProvider {
  readonly objects = new Map<string, PutObjectInput>();
  readonly signedUrlRequests: Array<{ key: string; ttlSeconds: number }> = [];

  putObject(input: PutObjectInput): Promise<void> {
    this.objects.set(input.key, input);
    return Promise.resolve();
  }

  deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }

  objectExists(key: string): Promise<boolean> {
    return Promise.resolve(this.objects.has(key));
  }

  getSignedReadUrl(key: string, ttlSeconds: number): Promise<string> {
    this.signedUrlRequests.push({ key, ttlSeconds });
    return Promise.resolve(`https://signed/${key}?ttl=${ttlSeconds}`);
  }

  getPublicUrl(key: string): string {
    return `${PUBLIC_BASE_URL}/${key}`;
  }

  getSignedUploadUrl(key: string, contentType: string): Promise<string> {
    return Promise.resolve(`https://upload/${key}?type=${contentType}`);
  }

  headObject(
    key: string,
  ): Promise<{ size: number; contentType: string } | null> {
    const object = this.objects.get(key);
    return Promise.resolve(
      object
        ? { size: object.body.length, contentType: object.contentType }
        : null,
    );
  }

  getObject(key: string): Promise<Buffer> {
    const object = this.objects.get(key);
    return object
      ? Promise.resolve(object.body)
      : Promise.reject(new Error('no existe'));
  }
}

const OPTIONS = { signedUrlTtlSeconds: 300 } as StorageOptions;

describe('StorageService', () => {
  let provider: FakeStorageProvider;
  let service: StorageService;

  beforeEach(() => {
    provider = new FakeStorageProvider();
    service = new StorageService(provider, OPTIONS);
  });

  describe('createTenantFolder', () => {
    it('crea un objeto vacío y privado como carpeta del tenant', async () => {
      await service.createTenantFolder(TENANT_ID);

      const folder = provider.objects.get(`tenants/${TENANT_ID}/`);
      expect(folder?.body.length).toBe(0);
      expect(folder?.visibility).toBe('private');
    });

    it('es idempotente', async () => {
      const putSpy = jest.spyOn(provider, 'putObject');

      await service.createTenantFolder(TENANT_ID);
      await service.createTenantFolder(TENANT_ID);

      expect(putSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('upload', () => {
    const baseInput = {
      tenantId: TENANT_ID,
      category: 'branding' as const,
      fileName: 'logo.png',
      body: Buffer.from('png'),
      contentType: 'image/png',
    };

    it('devuelve la URL pública de un archivo público', async () => {
      const stored = await service.upload({
        ...baseInput,
        visibility: 'public',
      });

      expect(stored.key).toMatch(`tenants/${TENANT_ID}/branding/`);
      expect(stored).toMatchObject({
        visibility: 'public',
        contentType: 'image/png',
        size: 3,
        url: `${PUBLIC_BASE_URL}/${stored.key}`,
      });
      expect(provider.objects.get(stored.key)?.visibility).toBe('public');
    });

    it('no expone URL de un archivo privado', async () => {
      const stored = await service.upload({
        ...baseInput,
        visibility: 'private',
      });

      expect(stored.url).toBeUndefined();
    });
  });

  describe('getAccessUrl', () => {
    const key = `tenants/${TENANT_ID}/documents/acta.pdf`;

    it('firma las URLs privadas con el TTL configurado', async () => {
      await expect(
        service.getAccessUrl(TENANT_ID, key, 'private'),
      ).resolves.toBe(`https://signed/${key}?ttl=300`);
    });

    it('devuelve la URL pública sin firmar', async () => {
      await expect(
        service.getAccessUrl(TENANT_ID, key, 'public'),
      ).resolves.toBe(`${PUBLIC_BASE_URL}/${key}`);
      expect(provider.signedUrlRequests).toHaveLength(0);
    });

    it('no entrega archivos de otro tenant', async () => {
      await expect(
        service.getAccessUrl(OTHER_TENANT_ID, key, 'private'),
      ).rejects.toThrow('no pertenece al tenant');
    });
  });

  describe('remove', () => {
    it('elimina un archivo del tenant', async () => {
      const stored = await service.upload({
        tenantId: TENANT_ID,
        category: 'documents',
        fileName: 'acta.pdf',
        body: Buffer.from('pdf'),
        contentType: 'application/pdf',
        visibility: 'private',
      });

      await service.remove(TENANT_ID, stored.key);

      expect(provider.objects.has(stored.key)).toBe(false);
    });

    it('rechaza eliminar archivos de otro tenant', async () => {
      await expect(
        service.remove(
          OTHER_TENANT_ID,
          `tenants/${TENANT_ID}/documents/acta.pdf`,
        ),
      ).rejects.toThrow('no pertenece al tenant');
    });
  });

  describe('withUploadRollback', () => {
    const upload = () =>
      service.upload({
        tenantId: TENANT_ID,
        category: 'documents',
        fileName: 'reglamento.pdf',
        body: Buffer.from('%PDF-1.7'),
        contentType: 'application/pdf',
        visibility: 'private',
      });

    it('conserva el archivo si la operación termina bien', async () => {
      const { key } = await upload();

      await expect(
        service.withUploadRollback(TENANT_ID, [key], () => Promise.resolve(1)),
      ).resolves.toBe(1);
      expect(provider.objects.has(key)).toBe(true);
    });

    it('borra el archivo y propaga el error si la operación falla', async () => {
      const { key } = await upload();

      await expect(
        service.withUploadRollback(TENANT_ID, [key], () =>
          Promise.reject(new Error('falló')),
        ),
      ).rejects.toThrow('falló');
      expect(provider.objects.has(key)).toBe(false);
    });

    it('un fallo al limpiar no oculta el error original', async () => {
      jest
        .spyOn(provider, 'deleteObject')
        .mockRejectedValueOnce(new Error('storage caído'));

      await expect(
        service.withUploadRollback(
          TENANT_ID,
          [`tenants/${TENANT_ID}/documents/x.pdf`],
          () => Promise.reject(new Error('falló')),
        ),
      ).rejects.toThrow('falló');
    });
  });

  describe('subida directa', () => {
    it('reserva una key del tenant y firma el PUT con el tipo de contenido', async () => {
      const target = await service.createUploadTarget({
        tenantId: TENANT_ID,
        category: 'assemblies',
        fileName: 'Acta Final.pdf',
        contentType: 'application/pdf',
      });

      expect(target.key).toMatch(
        new RegExp(
          `^tenants/${TENANT_ID}/assemblies/[0-9a-f-]{36}-acta-final\\.pdf$`,
        ),
      );
      expect(target.uploadUrl).toBe(
        `https://upload/${target.key}?type=application/pdf`,
      );
    });

    it('stat y read operan solo sobre keys del tenant', async () => {
      const key = `tenants/${OTHER_TENANT_ID}/assemblies/x.pdf`;

      await expect(service.stat(TENANT_ID, key)).rejects.toThrow(
        StorageKeyError,
      );
      await expect(service.read(TENANT_ID, key)).rejects.toThrow(
        StorageKeyError,
      );
    });

    it('stat devuelve null si el cliente no subió el archivo', async () => {
      await expect(
        service.stat(TENANT_ID, `tenants/${TENANT_ID}/assemblies/x.pdf`),
      ).resolves.toBeNull();
    });
  });
});
