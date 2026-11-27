import { Inject, Injectable, Logger } from '@nestjs/common';
import { StorageProvider } from './contracts/storage-provider';
import type {
  FileVisibility,
  ObjectMetadata,
  StorageOptions,
  StoredFile,
  UploadFileInput,
  UploadTarget,
  UploadTargetInput,
} from './contracts/storage.types';
import { ScopedObjectStore } from './scoped-object-store';
import { STORAGE_OPTIONS } from './storage.tokens';
import { tenantRootPrefix, tenantScope } from './tenant-storage-path';

const FOLDER_CONTENT_TYPE = 'application/x-directory';

/**
 * Punto único para guardar archivos aislados por tenant.
 * El `tenantId` debe provenir de la membresía resuelta en el backend.
 */
@Injectable()
export class StorageService {
  private readonly store: ScopedObjectStore;

  constructor(
    private readonly provider: StorageProvider,
    @Inject(STORAGE_OPTIONS) options: StorageOptions,
  ) {
    this.store = new ScopedObjectStore(
      provider,
      options,
      new Logger(StorageService.name),
    );
  }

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

  async upload({ tenantId, ...file }: UploadFileInput): Promise<StoredFile> {
    return this.store.upload(tenantScope(tenantId), file);
  }

  /** Reserva la key y entrega la URL para que el cliente suba el archivo directamente. */
  async createUploadTarget({
    tenantId,
    ...target
  }: UploadTargetInput): Promise<UploadTarget> {
    return this.store.createUploadTarget(tenantScope(tenantId), target);
  }

  async stat(tenantId: string, key: string): Promise<ObjectMetadata | null> {
    return this.store.stat(tenantScope(tenantId), key);
  }

  async read(tenantId: string, key: string): Promise<Buffer> {
    return this.store.read(tenantScope(tenantId), key);
  }

  async getAccessUrl(
    tenantId: string,
    key: string,
    visibility: FileVisibility,
  ): Promise<string> {
    return this.store.getAccessUrl(tenantScope(tenantId), key, visibility);
  }

  async remove(tenantId: string, key: string): Promise<void> {
    return this.store.remove(tenantScope(tenantId), key);
  }

  /** Si la operación falla, los archivos recién subidos no deben quedar huérfanos. */
  async withUploadRollback<T>(
    tenantId: string,
    uploadedKeys: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.store.withUploadRollback(
      tenantScope(tenantId),
      uploadedKeys,
      operation,
    );
  }

  async removeAllQuietly(
    tenantId: string,
    keys: readonly string[],
  ): Promise<void> {
    return this.store.removeAllQuietly(tenantScope(tenantId), keys);
  }

  /** Limpieza de mejor esfuerzo: un huérfano en el storage no debe tumbar la operación. */
  async removeQuietly(tenantId: string, key: string | null): Promise<void> {
    return this.store.removeQuietly(tenantScope(tenantId), key);
  }
}
