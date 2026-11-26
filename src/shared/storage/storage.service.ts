import { Inject, Injectable, Logger } from '@nestjs/common';
import { StorageProvider } from './contracts/storage-provider';
import type {
  FileVisibility,
  StorageOptions,
  StoredFile,
  UploadFileInput,
} from './contracts/storage.types';
import { STORAGE_OPTIONS } from './storage.tokens';
import {
  assertKeyBelongsToTenant,
  buildObjectKey,
  tenantRootPrefix,
} from './tenant-storage-path';

const FOLDER_CONTENT_TYPE = 'application/x-directory';

/**
 * Punto único para guardar archivos aislados por tenant.
 * El `tenantId` debe provenir de la membresía resuelta en el backend.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  constructor(
    private readonly provider: StorageProvider,
    @Inject(STORAGE_OPTIONS) private readonly options: StorageOptions,
  ) {}

  /**
   * Crea la carpeta `tenants/<id>/` (objeto vacío con barra final, como hace el
   * panel de Spaces). Es idempotente.
   */
  async createTenantFolder(tenantId: string): Promise<void> {
    const prefix = tenantRootPrefix(tenantId);
    if (await this.provider.objectExists(prefix)) return;

    await this.provider.putObject({
      key: prefix,
      body: Buffer.alloc(0),
      contentType: FOLDER_CONTENT_TYPE,
      visibility: 'private',
    });
  }

  async upload({
    tenantId,
    category,
    fileName,
    body,
    contentType,
    visibility,
  }: UploadFileInput): Promise<StoredFile> {
    const key = buildObjectKey({ tenantId, category, fileName });
    await this.provider.putObject({ key, body, contentType, visibility });

    return {
      key,
      visibility,
      contentType,
      size: body.length,
      url:
        visibility === 'public' ? this.provider.getPublicUrl(key) : undefined,
    };
  }

  async getAccessUrl(
    tenantId: string,
    key: string,
    visibility: FileVisibility,
  ): Promise<string> {
    assertKeyBelongsToTenant(tenantId, key);
    return visibility === 'public'
      ? this.provider.getPublicUrl(key)
      : this.provider.getSignedReadUrl(key, this.options.signedUrlTtlSeconds);
  }

  async remove(tenantId: string, key: string): Promise<void> {
    assertKeyBelongsToTenant(tenantId, key);
    await this.provider.deleteObject(key);
  }

  /** Si la operación falla, los archivos recién subidos no deben quedar huérfanos. */
  async withUploadRollback<T>(
    tenantId: string,
    uploadedKeys: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      await this.removeAllQuietly(tenantId, uploadedKeys);
      throw error;
    }
  }

  async removeAllQuietly(
    tenantId: string,
    keys: readonly string[],
  ): Promise<void> {
    await Promise.all(keys.map((key) => this.removeQuietly(tenantId, key)));
  }

  /** Limpieza de mejor esfuerzo: un huérfano en el storage no debe tumbar la operación. */
  async removeQuietly(tenantId: string, key: string | null): Promise<void> {
    if (!key) return;
    try {
      await this.remove(tenantId, key);
    } catch (error) {
      this.logger.warn(
        `No se pudo eliminar el archivo ${key}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
