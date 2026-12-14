import { BadRequestException } from '@nestjs/common';
import type { UploadedFileData } from '../../shared/http/uploaded-file';
import { detectImageType, normalizeImageMime } from './detect-image-type';

/** Único formato de las imágenes que se incrustan en correos y PDF (logo, firma). */
export const PNG_CONTENT_TYPE = 'image/png';

/** Mensajes en la voz de cada imagen («El logo está vacío.», «La firma está vacía.»). */
export interface PngUploadMessages {
  empty: string;
  tooLarge: string;
  notPng: string;
  mismatch: string;
}

export interface PngUploadRule {
  maxBytes: number;
  messages: PngUploadMessages;
}

export interface ValidatedPng {
  fileName: string;
  body: Buffer;
  contentType: typeof PNG_CONTENT_TYPE;
}

/**
 * Valida una imagen PNG subida por tamaño y por su contenido real (firma del
 * archivo), no por la extensión; además exige que el MIME declarado coincida.
 */
export function assertPngUpload(
  file: UploadedFileData,
  { maxBytes, messages }: PngUploadRule,
): ValidatedPng {
  if (file.size === 0) throw new BadRequestException(messages.empty);
  if (file.size > maxBytes) throw new BadRequestException(messages.tooLarge);
  if (detectImageType(file.buffer) !== PNG_CONTENT_TYPE) {
    throw new BadRequestException(messages.notPng);
  }
  if (normalizeImageMime(file.mimetype) !== PNG_CONTENT_TYPE) {
    throw new BadRequestException(messages.mismatch);
  }
  return {
    fileName: file.originalname,
    body: file.buffer,
    contentType: PNG_CONTENT_TYPE,
  };
}
