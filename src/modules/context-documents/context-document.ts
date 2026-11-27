import type { ValidatedDocumentFile } from './document-file';

export const CONTEXT_DOCUMENT_LIMITS = {
  name: 150,
  fileName: 255,
  contentType: 255,
} as const;

/**
 * Columnas comunes de un documento de contexto del agente de IA, sea de la
 * plataforma o de un conjunto. El binario vive privado en el storage.
 */
export interface ContextDocumentRecord {
  id: string;
  name: string;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedById: string;
  createdAt: Date;
}

export interface ContextDocumentView {
  id: string;
  name: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: Date;
  /** URL prefirmada de lectura (temporal). */
  url: string;
}

/** Archivo ya subido al storage, pendiente de registrarse en BD. */
export interface UploadedContextDocument {
  name: string;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/** Edición: renombrar, reemplazar el archivo o ambas. */
export interface ContextDocumentChanges {
  name?: string;
  file?: ValidatedDocumentFile;
}

export const toContextDocumentView = (
  document: ContextDocumentRecord,
  url: string,
): ContextDocumentView => ({
  id: document.id,
  name: document.name,
  fileName: document.fileName,
  contentType: document.contentType,
  sizeBytes: document.sizeBytes,
  uploadedAt: document.createdAt,
  url,
});

/** Lo que se audita de un documento: nunca la key del storage. */
export const contextDocumentAuditValues = ({
  name,
  fileName,
  sizeBytes,
}: Pick<ContextDocumentRecord, 'name' | 'fileName' | 'sizeBytes'>) => ({
  name,
  fileName,
  sizeBytes,
});
