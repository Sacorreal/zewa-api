import { Inject, Injectable, Logger } from '@nestjs/common';
import { StorageProvider } from './contracts/storage-provider';
import type {
  FileVisibility,
  PlatformStorageCategory,
  StorageOptions,
  StoredFile,
} from './contracts/storage.types';
import { ScopedObjectStore } from './scoped-object-store';
import { PLATFORM_SCOPE } from './storage-path';
import { STORAGE_OPTIONS } from './storage.tokens';

export interface PlatformUploadInput {
  category: PlatformStorageCategory;
  fileName: string;
  body: Buffer;
  contentType: string;
  visibility: FileVisibility;
}

/**
 * Archivos globales de ZEWA, fuera de la carpeta de cualquier tenant
 * (`platform/<categoría>/...`). Solo los usan módulos de alcance global.
 */
@Injectable()
export class PlatformStorageService {
  private readonly store: ScopedObjectStore;

  constructor(
    provider: StorageProvider,
    @Inject(STORAGE_OPTIONS) options: StorageOptions,
  ) {
    this.store = new ScopedObjectStore(
      provider,
      options,
      new Logger(PlatformStorageService.name),
    );
  }

  upload(file: PlatformUploadInput): Promise<StoredFile> {
    return this.store.upload(PLATFORM_SCOPE, file);
  }

  read(key: string): Promise<Buffer> {
    return this.store.read(PLATFORM_SCOPE, key);
  }

  getAccessUrl(key: string, visibility: FileVisibility): Promise<string> {
    return this.store.getAccessUrl(PLATFORM_SCOPE, key, visibility);
  }

  withUploadRollback<T>(
    uploadedKeys: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.store.withUploadRollback(
      PLATFORM_SCOPE,
      uploadedKeys,
      operation,
    );
  }

  removeQuietly(key: string | null): Promise<void> {
    return this.store.removeQuietly(PLATFORM_SCOPE, key);
  }

  removeAllQuietly(keys: readonly string[]): Promise<void> {
    return this.store.removeAllQuietly(PLATFORM_SCOPE, keys);
  }
}
