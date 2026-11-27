import type { StorageProvider } from './contracts/storage-provider';
import type { StorageOptions } from './contracts/storage.types';
import { PlatformStorageService } from './platform-storage.service';

const OPTIONS = { signedUrlTtlSeconds: 600 } as StorageOptions;

describe('PlatformStorageService', () => {
  const provider = {
    putObject: jest.fn(),
    getObject: jest.fn(),
    deleteObject: jest.fn(),
    getSignedReadUrl: jest.fn().mockResolvedValue('https://signed/url'),
  };
  const service = new PlatformStorageService(
    provider as unknown as StorageProvider,
    OPTIONS,
  );

  beforeEach(() => jest.clearAllMocks());

  it('sube a platform/<categoría>/ con la visibilidad indicada', async () => {
    const stored = await service.upload({
      category: 'documents',
      fileName: 'ley.pdf',
      body: Buffer.from('ley'),
      contentType: 'application/pdf',
      visibility: 'private',
    });

    expect(stored.key).toMatch(/^platform\/documents\//);
    expect(stored.url).toBeUndefined();
    expect(provider.putObject).toHaveBeenCalledWith(
      expect.objectContaining({ key: stored.key, visibility: 'private' }),
    );
  });

  it('firma la lectura privada con el TTL configurado', async () => {
    await expect(
      service.getAccessUrl('platform/documents/ley.pdf', 'private'),
    ).resolves.toBe('https://signed/url');
    expect(provider.getSignedReadUrl).toHaveBeenCalledWith(
      'platform/documents/ley.pdf',
      600,
    );
  });

  it('no lee ni borra archivos de un tenant', async () => {
    const tenantKey =
      'tenants/3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f/documents/a.pdf';

    await expect(service.read(tenantKey)).rejects.toThrow(
      'no pertenece a la plataforma',
    );
    await service.removeQuietly(tenantKey);
    expect(provider.deleteObject).not.toHaveBeenCalled();
  });
});
