import type {
  PlatformStorageService,
  StorageService,
} from '../../shared/storage';
import type { ValidatedDocumentFile } from './document-file';

/**
 * Dónde viven los archivos de una biblioteca de documentos de contexto. Oculta
 * si el dueño es un conjunto o la plataforma: siempre privados, categoría `documents`.
 */
export interface DocumentFileStore {
  upload(file: ValidatedDocumentFile): Promise<{ key: string; size: number }>;
  accessUrl(key: string): Promise<string>;
  read(key: string): Promise<Buffer>;
  withUploadRollback<T>(
    keys: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T>;
  removeQuietly(key: string): Promise<void>;
  removeAllQuietly(keys: readonly string[]): Promise<void>;
}

const CATEGORY = 'documents';
const VISIBILITY = 'private';

export const tenantDocumentFiles = (
  storage: StorageService,
  tenantId: string,
): DocumentFileStore => ({
  upload: (file) =>
    storage.upload({
      tenantId,
      category: CATEGORY,
      visibility: VISIBILITY,
      ...file,
    }),
  accessUrl: (key) => storage.getAccessUrl(tenantId, key, VISIBILITY),
  read: (key) => storage.read(tenantId, key),
  withUploadRollback: (keys, operation) =>
    storage.withUploadRollback(tenantId, keys, operation),
  removeQuietly: (key) => storage.removeQuietly(tenantId, key),
  removeAllQuietly: (keys) => storage.removeAllQuietly(tenantId, keys),
});

export const platformDocumentFiles = (
  storage: PlatformStorageService,
): DocumentFileStore => ({
  upload: (file) =>
    storage.upload({ category: CATEGORY, visibility: VISIBILITY, ...file }),
  accessUrl: (key) => storage.getAccessUrl(key, VISIBILITY),
  read: (key) => storage.read(key),
  withUploadRollback: (keys, operation) =>
    storage.withUploadRollback(keys, operation),
  removeQuietly: (key) => storage.removeQuietly(key),
  removeAllQuietly: (keys) => storage.removeAllQuietly(keys),
});
