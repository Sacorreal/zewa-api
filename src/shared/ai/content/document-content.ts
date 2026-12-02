import {
  LLM_IMAGE_MEDIA_TYPES,
  type LlmContentPart,
  type LlmImageMediaType,
} from '../contracts/llm.types';

/** Documento que se puede entregar al modelo (p. ej. `ContextDocumentRef`). */
export interface ReadableDocument {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  read(): Promise<Buffer>;
}

/** Por qué un documento no llegó al modelo; el agente debe tenerlo en cuenta. */
export enum DocumentOmission {
  /** Formato que el modelo no puede leer (Word, audio, hoja de cálculo...). */
  UnsupportedFormat = 'UNSUPPORTED_FORMAT',
  /** No cabe en el presupuesto de la petición; nunca se trunca en silencio. */
  OverBudget = 'OVER_BUDGET',
  /** El archivo no se pudo leer o convertir (dañado, vacío). */
  Unreadable = 'UNREADABLE',
}

export type PreparedDocument<D extends ReadableDocument> =
  | { document: D; part: LlmContentPart; omission: null }
  | { document: D; part: null; omission: DocumentOmission };

type DocumentKind = 'pdf' | 'image' | 'text' | null;

const TEXT_MIME = ['application/json', 'application/csv'];
/** Solo con un MIME genérico se deduce el formato por la extensión. */
const GENERIC_MIME = ['', 'application/octet-stream', 'binary/octet-stream'];
const EXTENSION_KIND: Record<string, Exclude<DocumentKind, null>> = {
  pdf: 'pdf',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  webp: 'image',
  txt: 'text',
  md: 'text',
  csv: 'text',
};
const EXTENSION_IMAGE_TYPE: Record<string, LlmImageMediaType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const extensionOf = (fileName: string): string =>
  fileName.toLowerCase().split('.').pop() ?? '';

const isImageMediaType = (value: string): value is LlmImageMediaType =>
  (LLM_IMAGE_MEDIA_TYPES as readonly string[]).includes(value);

function kindOf({ contentType, fileName }: ReadableDocument): DocumentKind {
  const mime = contentType.toLowerCase();
  if (mime === 'application/pdf') return 'pdf';
  if (isImageMediaType(mime)) return 'image';
  if (mime.startsWith('text/') || TEXT_MIME.includes(mime)) return 'text';
  if (!GENERIC_MIME.includes(mime)) return null;
  return EXTENSION_KIND[extensionOf(fileName)] ?? null;
}

function imageMediaType(document: ReadableDocument): LlmImageMediaType {
  const mime = document.contentType.toLowerCase();
  return isImageMediaType(mime)
    ? mime
    : EXTENSION_IMAGE_TYPE[extensionOf(document.fileName)];
}

async function toPart(
  document: ReadableDocument,
  kind: Exclude<DocumentKind, null>,
): Promise<LlmContentPart | null> {
  const data = await document.read();
  if (data.length === 0) return null;
  switch (kind) {
    case 'pdf':
      return { type: 'pdf', fileName: document.fileName, data };
    case 'image':
      return {
        type: 'image',
        fileName: document.fileName,
        mediaType: imageMediaType(document),
        data,
      };
    case 'text':
      return { type: 'text', text: data.toString('utf8') };
  }
}

/**
 * Convierte documentos en bloques para el modelo, en el mismo orden y sin
 * depender del proveedor: PDF e imágenes van nativos y los de texto plano,
 * como texto. Lo que no se puede entregar (p. ej. Word) queda marcado con su
 * motivo.
 */
export async function prepareDocuments<D extends ReadableDocument>(
  documents: readonly D[],
  budgetBytes: number,
): Promise<PreparedDocument<D>[]> {
  let remaining = budgetBytes;
  const prepared: PreparedDocument<D>[] = [];

  for (const document of documents) {
    const kind = kindOf(document);
    if (!kind) {
      prepared.push({
        document,
        part: null,
        omission: DocumentOmission.UnsupportedFormat,
      });
      continue;
    }
    if (document.sizeBytes > remaining) {
      prepared.push({
        document,
        part: null,
        omission: DocumentOmission.OverBudget,
      });
      continue;
    }
    const part = await toPart(document, kind).catch(() => null);
    if (!part) {
      prepared.push({
        document,
        part: null,
        omission: DocumentOmission.Unreadable,
      });
      continue;
    }
    remaining -= document.sizeBytes;
    prepared.push({ document, part, omission: null });
  }
  return prepared;
}
