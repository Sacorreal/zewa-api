import {
  BadRequestException,
  Injectable,
  type PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { UploadedFileData } from '../../shared/http/uploaded-file';
import { CONTEXT_DOCUMENT_LIMITS } from './context-document';

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_DOCUMENTS_PER_UPLOAD = 10;
/** Tope conjunto de una carga de varios documentos (memoria del servidor). */
export const MAX_DOCUMENTS_TOTAL_BYTES = 50 * 1024 * 1024;
/** Como con el logo: el exceso lo rechaza el pipe con un mensaje claro. */
export const DOCUMENT_UPLOAD_LIMIT_BYTES = MAX_DOCUMENT_BYTES + 1024 * 1024;
export const DOCUMENT_FIELD = 'file';

/** Todo PDF empieza con esta firma, sin importar lo que declare el navegador. */
const PDF_SIGNATURE = Buffer.from('%PDF-');
const MARKDOWN_EXTENSIONS = ['.md', '.markdown'];
const NUL_BYTE = 0;

interface DocumentFormat {
  contentType: string;
  matches(file: UploadedFileData): boolean;
}

const hasExtension = (fileName: string, extensions: readonly string[]) =>
  extensions.some((extension) => fileName.toLowerCase().endsWith(extension));

function isUtf8Text(body: Buffer): boolean {
  if (body.includes(NUL_BYTE)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(body);
    return true;
  } catch {
    return false;
  }
}

/**
 * Formatos que el agente de IA lee: PDF de forma nativa y Markdown como texto.
 * El PDF se reconoce por su firma; el Markdown, que no tiene firma, por su
 * extensión y por ser texto UTF-8 válido.
 */
const DOCUMENT_FORMATS: readonly DocumentFormat[] = [
  {
    contentType: 'application/pdf',
    matches: ({ buffer }) =>
      buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE),
  },
  {
    contentType: 'text/markdown; charset=utf-8',
    matches: ({ originalname, buffer }) =>
      hasExtension(originalname, MARKDOWN_EXTENSIONS) && isUtf8Text(buffer),
  },
];

export interface ValidatedDocumentFile {
  fileName: string;
  body: Buffer;
  contentType: string;
}

/** Archivo validado junto con el nombre que le dio quien lo carga. */
export interface NamedDocument extends ValidatedDocumentFile {
  name: string;
}

/** Recibe un documento del campo multipart `file`. */
export const DocumentUpload = () =>
  UseInterceptors(
    FileInterceptor(DOCUMENT_FIELD, {
      limits: { fileSize: DOCUMENT_UPLOAD_LIMIT_BYTES, files: 1 },
    }),
  );

/** PDF o Markdown (ver `DOCUMENT_FORMATS`). Se validan formato, tamaño y que no esté vacío. */
export function validateDocumentFile(
  file: UploadedFileData,
): ValidatedDocumentFile {
  if (file.size === 0) {
    throw new BadRequestException(
      `El documento «${file.originalname}» está vacío.`,
    );
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new BadRequestException(
      `El documento «${file.originalname}» supera 20 MB.`,
    );
  }
  const format = DOCUMENT_FORMATS.find((candidate) => candidate.matches(file));
  if (!format) {
    throw new BadRequestException(
      `El documento «${file.originalname}» debe ser un PDF o un archivo Markdown (.md).`,
    );
  }
  return {
    fileName: file.originalname.slice(-CONTEXT_DOCUMENT_LIMITS.fileName),
    body: file.buffer,
    contentType: format.contentType,
  };
}

/** Empareja por posición los nombres del formulario con los archivos recibidos. */
export function nameDocuments(
  names: readonly string[] = [],
  files: readonly ValidatedDocumentFile[] = [],
): NamedDocument[] {
  if (names.length !== files.length) {
    throw new BadRequestException(
      'Cada documento debe tener un nombre y un archivo.',
    );
  }
  if (files.length > MAX_DOCUMENTS_PER_UPLOAD) {
    throw new BadRequestException(
      `Puedes cargar hasta ${MAX_DOCUMENTS_PER_UPLOAD} documentos a la vez.`,
    );
  }
  const totalBytes = files.reduce((sum, { body }) => sum + body.length, 0);
  if (totalBytes > MAX_DOCUMENTS_TOTAL_BYTES) {
    throw new BadRequestException(
      'Los documentos no pueden superar 50 MB en total.',
    );
  }
  return files.map((file, index) => ({ ...file, name: names[index] }));
}

/** Documento obligatorio de una carga individual. */
@Injectable()
export class DocumentFilePipe implements PipeTransform<
  UploadedFileData | undefined,
  ValidatedDocumentFile
> {
  transform(file: UploadedFileData | undefined): ValidatedDocumentFile {
    if (!file) throw new BadRequestException('Adjunta el documento.');
    return validateDocumentFile(file);
  }
}

/** Archivo opcional de una edición: si no llega, se conserva el actual. */
@Injectable()
export class OptionalDocumentFilePipe implements PipeTransform<
  UploadedFileData | undefined,
  ValidatedDocumentFile | undefined
> {
  transform(
    file: UploadedFileData | undefined,
  ): ValidatedDocumentFile | undefined {
    return file ? validateDocumentFile(file) : undefined;
  }
}
