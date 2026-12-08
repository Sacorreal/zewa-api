import { BadRequestException, ConflictException } from '@nestjs/common';
import type { StorageService } from './storage.service';

/** Archivo que el navegador subió directo al storage con una URL prefirmada. */
export interface DeclaredUpload {
  tenantId: string;
  storageKey: string;
  sizeBytes: number;
}

/**
 * Tamaño del objeto subido. 409 si todavía no llega: la subida sigue
 * reservada y se puede reintentar.
 */
export async function arrivedUploadSize(
  storage: StorageService,
  { tenantId, storageKey }: DeclaredUpload,
): Promise<number> {
  const stored = await storage.stat(tenantId, storageKey);
  if (!stored) {
    throw new ConflictException(
      'El archivo todavía no se ha subido. Vuelve a intentarlo.',
    );
  }
  return stored.size;
}

/** 400 si lo recibido no es lo que se declaró al reservar. */
export function assertDeclaredSize(
  upload: DeclaredUpload,
  storedSize: number,
): void {
  if (storedSize !== upload.sizeBytes) {
    throw new BadRequestException(
      'El archivo recibido no coincide con el declarado. Súbelo de nuevo.',
    );
  }
}
