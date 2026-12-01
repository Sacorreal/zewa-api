import { BadRequestException } from '@nestjs/common';

export const MB = 1024 * 1024;
export const GB = 1024 * MB;

/** Formato aceptado: coincide por tipo MIME o, si el navegador no lo informa, por extensión. */
export interface FileFormat {
  description: string;
  mimeTypes?: readonly string[];
  mimePrefixes?: readonly string[];
  extensions: readonly string[];
}

export const PDF: FileFormat = {
  description: 'PDF',
  mimeTypes: ['application/pdf'],
  extensions: ['pdf'],
};

/** Límites de un archivo del expediente. */
export interface FileRule {
  label: string;
  maxBytes: number;
  /** `null`: cualquier formato. */
  format: FileFormat | null;
}

export interface FileSpec {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

const extensionOf = (fileName: string): string =>
  fileName.includes('.') ? (fileName.split('.').pop() ?? '').toLowerCase() : '';

function matchesFormat(
  format: FileFormat,
  { fileName, contentType }: FileSpec,
): boolean {
  const mime = contentType.toLowerCase();
  return (
    (format.mimeTypes?.includes(mime) ?? false) ||
    (format.mimePrefixes?.some((prefix) => mime.startsWith(prefix)) ?? false) ||
    format.extensions.includes(extensionOf(fileName))
  );
}

const formatSize = (bytes: number): string =>
  bytes >= GB ? `${bytes / GB} GB` : `${bytes / MB} MB`;

/** Valida tamaño y formato del archivo declarado antes de entregar la URL de subida. */
export function assertFileAllowed(rule: FileRule, file: FileSpec): void {
  if (file.sizeBytes <= 0) {
    throw new BadRequestException('El archivo está vacío.');
  }
  if (file.sizeBytes > rule.maxBytes) {
    throw new BadRequestException(
      `«${rule.label}» admite archivos de hasta ${formatSize(rule.maxBytes)}.`,
    );
  }
  if (rule.format && !matchesFormat(rule.format, file)) {
    throw new BadRequestException(
      `«${rule.label}» solo admite ${rule.format.description}.`,
    );
  }
}
