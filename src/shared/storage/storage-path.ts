import { randomUUID } from 'node:crypto';
import { PLATFORM_STORAGE_CATEGORIES } from './contracts/storage.types';
import { StorageKeyError } from './storage.errors';

const MAX_BASE_NAME_LENGTH = 80;
const FALLBACK_BASE_NAME = 'archivo';

/**
 * Carpeta raíz donde un dueño (un tenant o la plataforma) guarda sus archivos,
 * con las categorías que admite. Ninguna operación puede salir de ella.
 */
export interface StorageScope {
  /** Prefijo con barra final, p. ej. `tenants/<id>/` o `platform/`. */
  readonly root: string;
  readonly categories: readonly string[];
  /** Completa el mensaje «El archivo solicitado no pertenece …». */
  readonly ownerLabel: string;
}

/** Archivos globales de ZEWA (p. ej. el contexto documental del agente de IA). */
export const PLATFORM_SCOPE: StorageScope = {
  root: 'platform/',
  categories: PLATFORM_STORAGE_CATEGORIES,
  ownerLabel: 'a la plataforma',
};

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Deja solo un nombre seguro: sin rutas, acentos ni caracteres especiales. */
export function sanitizeFileName(fileName: string): string {
  const baseName = fileName.split(/[\\/]/).pop() ?? '';
  const dotIndex = baseName.lastIndexOf('.');
  const hasExtension = dotIndex > 0;

  const name =
    slugify(hasExtension ? baseName.slice(0, dotIndex) : baseName).slice(
      0,
      MAX_BASE_NAME_LENGTH,
    ) || FALLBACK_BASE_NAME;
  const extension = hasExtension ? slugify(baseName.slice(dotIndex + 1)) : '';

  return extension ? `${name}.${extension}` : name;
}

/** `<root><category>/<uuid>-<nombre-saneado>.<ext>` */
export function buildScopedKey(
  scope: StorageScope,
  category: string,
  fileName: string,
): string {
  if (!scope.categories.includes(category)) {
    throw new StorageKeyError(
      `Categoría de storage desconocida: "${category}".`,
    );
  }
  return `${scope.root}${category}/${randomUUID()}-${sanitizeFileName(fileName)}`;
}

/** Impide operar sobre archivos de otro dueño o salir de su carpeta. */
export function assertKeyInScope(scope: StorageScope, key: string): void {
  const escapesFolder = key.split('/').some((part) => part === '..');

  if (!key.startsWith(scope.root) || key === scope.root || escapesFolder) {
    throw new StorageKeyError(
      `El archivo solicitado no pertenece ${scope.ownerLabel}.`,
    );
  }
}
