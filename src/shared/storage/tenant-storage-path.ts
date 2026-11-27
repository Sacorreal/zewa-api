import {
  STORAGE_CATEGORIES,
  type StorageCategory,
} from './contracts/storage.types';
import { StorageKeyError } from './storage.errors';
import {
  assertKeyInScope,
  buildScopedKey,
  type StorageScope,
} from './storage-path';

export { sanitizeFileName } from './storage-path';

const TENANTS_ROOT = 'tenants';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ObjectKeyParts {
  tenantId: string;
  category: StorageCategory;
  fileName: string;
}

function assertValidTenantId(tenantId: string): void {
  if (!UUID_PATTERN.test(tenantId)) {
    throw new StorageKeyError(`tenantId inválido para storage: "${tenantId}".`);
  }
}

/** Carpeta raíz del tenant: `tenants/<tenantId>/`. */
export function tenantRootPrefix(tenantId: string): string {
  assertValidTenantId(tenantId);
  return `${TENANTS_ROOT}/${tenantId}/`;
}

export function tenantScope(tenantId: string): StorageScope {
  return {
    root: tenantRootPrefix(tenantId),
    categories: STORAGE_CATEGORIES,
    ownerLabel: 'al tenant',
  };
}

/** `tenants/<tenantId>/<category>/<uuid>-<nombre-saneado>.<ext>` */
export function buildObjectKey({
  tenantId,
  category,
  fileName,
}: ObjectKeyParts): string {
  return buildScopedKey(tenantScope(tenantId), category, fileName);
}

/** Impide operar sobre archivos de otro tenant o salir de su carpeta. */
export function assertKeyBelongsToTenant(tenantId: string, key: string): void {
  assertKeyInScope(tenantScope(tenantId), key);
}
