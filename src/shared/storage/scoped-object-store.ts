import type { Logger } from '@nestjs/common';
import type { StorageProvider } from './contracts/storage-provider';
import type {
  FileVisibility,
  ObjectMetadata,
  StorageOptions,
  StoredFile,
} from './contracts/storage.types';
import {
  assertKeyInScope,
  buildScopedKey,
  type StorageScope,
} from './storage-path';

export interface ScopedUploadInput {
  category: string;
  fileName: string;
  body: Buffer;
  contentType: string;
  visibility: FileVisibility;
}

export interface ScopedUploadTargetInput {
  category: string;
  fileName: string;
  contentType: string;
}

/**
 * Operaciones de archivos confinadas a un ámbito (`StorageScope`): toda key se
 * genera dentro de su carpeta y se valida antes de leerla o borrarla. La usan
 * las fachadas por tenant (`StorageService`) y de plataforma.
 */
export class ScopedObjectStore {
  constructor(
    private readonly provider: StorageProvider,
    private readonly options: StorageOptions,
    private readonly logger: Logger,
  ) {}

  async upload(
    scope: StorageScope,
    { category, fileName, body, contentType, visibility }: ScopedUploadInput,
  ): Promise<StoredFile> {
    const key = buildScopedKey(scope, category, fileName);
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

  async createUploadTarget(
    scope: StorageScope,
    { category, fileName, contentType }: ScopedUploadTargetInput,
  ): Promise<{ key: string; uploadUrl: string }> {
    const key = buildScopedKey(scope, category, fileName);
    const uploadUrl = await this.provider.getSignedUploadUrl(
      key,
      contentType,
      this.options.signedUrlTtlSeconds,
    );
    return { key, uploadUrl };
  }

  async stat(scope: StorageScope, key: string): Promise<ObjectMetadata | null> {
    assertKeyInScope(scope, key);
    return this.provider.headObject(key);
  }

  async read(scope: StorageScope, key: string): Promise<Buffer> {
    assertKeyInScope(scope, key);
    return this.provider.getObject(key);
  }

  async getAccessUrl(
    scope: StorageScope,
    key: string,
    visibility: FileVisibility,
  ): Promise<string> {
    assertKeyInScope(scope, key);
    return visibility === 'public'
      ? this.provider.getPublicUrl(key)
      : this.provider.getSignedReadUrl(key, this.options.signedUrlTtlSeconds);
  }

  async remove(scope: StorageScope, key: string): Promise<void> {
    assertKeyInScope(scope, key);
    await this.provider.deleteObject(key);
  }

  /** Si la operación falla, los archivos recién subidos no deben quedar huérfanos. */
  async withUploadRollback<T>(
    scope: StorageScope,
    uploadedKeys: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      await this.removeAllQuietly(scope, uploadedKeys);
      throw error;
    }
  }

  async removeAllQuietly(
    scope: StorageScope,
    keys: readonly string[],
  ): Promise<void> {
    await Promise.all(keys.map((key) => this.removeQuietly(scope, key)));
  }

  /** Limpieza de mejor esfuerzo: un huérfano en el storage no debe tumbar la operación. */
  async removeQuietly(scope: StorageScope, key: string | null): Promise<void> {
    if (!key) return;
    try {
      await this.remove(scope, key);
    } catch (error) {
      this.logger.warn(
        `No se pudo eliminar el archivo ${key}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
