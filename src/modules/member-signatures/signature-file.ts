import {
  BadRequestException,
  Injectable,
  type PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { UploadedFileData } from '../../shared/http/uploaded-file';
import {
  assertPngUpload,
  type PngUploadRule,
  type ValidatedPng,
} from '../../utils/image/png-upload';

export const MAX_SIGNATURE_BYTES = 1024 * 1024;
/** Tope de Multer algo mayor: el exceso lo rechaza el pipe con un mensaje claro. */
const SIGNATURE_UPLOAD_LIMIT_BYTES = MAX_SIGNATURE_BYTES + 512 * 1024;
export const SIGNATURE_FIELD = 'file';

const SIGNATURE_RULE: PngUploadRule = {
  maxBytes: MAX_SIGNATURE_BYTES,
  messages: {
    empty: 'La imagen de la firma está vacía.',
    tooLarge: 'La imagen de la firma no puede superar 1 MB.',
    notPng: 'La firma debe ser una imagen PNG.',
    mismatch:
      'El contenido de la firma no corresponde al tipo de archivo declarado.',
  },
};

/** Recibe la imagen de la firma del campo multipart `file`. */
export const SignatureUpload = () =>
  UseInterceptors(
    FileInterceptor(SIGNATURE_FIELD, {
      limits: { fileSize: SIGNATURE_UPLOAD_LIMIT_BYTES, files: 1 },
    }),
  );

/** Firma obligatoria en la carga: PNG real de hasta 1 MB. */
@Injectable()
export class SignatureFilePipe implements PipeTransform<
  UploadedFileData | undefined,
  ValidatedPng
> {
  transform(file: UploadedFileData | undefined): ValidatedPng {
    if (!file) {
      throw new BadRequestException('Adjunta la imagen PNG de tu firma.');
    }
    return assertPngUpload(file, SIGNATURE_RULE);
  }
}
