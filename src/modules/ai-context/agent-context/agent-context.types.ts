import { createHash } from 'node:crypto';
import type { ContextDocumentRecord } from '../../context-documents/context-document';

/** Capas del contexto, de la más general a la más específica. */
export enum ContextLayerScope {
  Platform = 'PLATFORM',
  Tenant = 'TENANT',
  Process = 'PROCESS',
}

/** Documento listo para el agente: metadatos y lectura perezosa del binario. */
export interface ContextDocumentRef {
  id: string;
  name: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /**
   * Huella de la versión del archivo: cambia cuando se reemplaza aunque el id
   * se conserve. Permite saber si un resultado se apoyó en otra versión.
   */
  fingerprint?: string;
  read(): Promise<Buffer>;
}

export interface ContextLayer {
  scope: ContextLayerScope;
  title: string;
  documents: ContextDocumentRef[];
}

/** Marco documental completo que consume el agente para un caso concreto. */
export interface AgentContext {
  layers: ContextLayer[];
}

/**
 * Proceso del que se pide contexto: `kind` identifica el tipo (p. ej. el
 * sancionatorio por inasistencia) y `referenceId` la instancia (su expediente).
 */
export interface ProcessContextRequest {
  kind: string;
  referenceId: string;
}

export interface AgentContextRequest {
  /** Siempre resuelto en el backend (membresía), nunca enviado por el cliente. */
  tenantId: string;
  process?: ProcessContextRequest;
}

export const toContextDocumentRefs = <E extends ContextDocumentRecord>(
  documents: readonly E[],
  read: (document: E) => Promise<Buffer>,
): ContextDocumentRef[] =>
  documents.map((document) => ({
    id: document.id,
    name: document.name,
    fileName: document.fileName,
    contentType: document.contentType,
    sizeBytes: document.sizeBytes,
    fingerprint: fingerprintOf(document.storageKey),
    read: () => read(document),
  }));

/** Huella corta de la key del archivo (sin exponer la key). */
export const fingerprintOf = (storageKey: string): string =>
  createHash('sha256').update(storageKey).digest('hex').slice(0, 16);
