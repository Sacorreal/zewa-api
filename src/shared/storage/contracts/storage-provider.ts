import type { ObjectMetadata, PutObjectInput } from './storage.types';

/**
 * Puerto hacia el proveedor de almacenamiento de objetos. No conoce tenants:
 * opera sobre keys ya construidas. Cambiar de proveedor = otra implementación.
 */
export abstract class StorageProvider {
  abstract putObject(input: PutObjectInput): Promise<void>;
  abstract deleteObject(key: string): Promise<void>;
  abstract objectExists(key: string): Promise<boolean>;
  abstract getSignedReadUrl(key: string, ttlSeconds: number): Promise<string>;
  abstract getPublicUrl(key: string): string;
  /** URL prefirmada para que el cliente suba el objeto con `PUT` (privado). */
  abstract getSignedUploadUrl(
    key: string,
    contentType: string,
    ttlSeconds: number,
  ): Promise<string>;
  /** `null` si el objeto no existe. */
  abstract headObject(key: string): Promise<ObjectMetadata | null>;
  abstract getObject(key: string): Promise<Buffer>;
}
