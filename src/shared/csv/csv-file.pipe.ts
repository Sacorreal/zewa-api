import {
  BadRequestException,
  Injectable,
  type PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { UploadedFileData } from '../http/uploaded-file';

export const CSV_FIELD = 'file';
export const MAX_CSV_BYTES = 2 * 1024 * 1024;
/** Tope de Multer algo mayor para que el exceso lo explique `CsvFilePipe`. */
const CSV_UPLOAD_LIMIT_BYTES = MAX_CSV_BYTES + 512 * 1024;
const CSV_MIME_TYPES = new Set([
  'text/csv',
  'text/plain',
  'application/csv',
  'application/vnd.ms-excel',
  'application/octet-stream',
]);

/** Recibe el archivo de una carga masiva en el campo multipart `file`. */
export const CsvUpload = () =>
  UseInterceptors(
    FileInterceptor(CSV_FIELD, {
      limits: { fileSize: CSV_UPLOAD_LIMIT_BYTES, files: 1 },
    }),
  );

/** Exige un CSV de texto, no vacío y de hasta 2 MB; devuelve su contenido. */
@Injectable()
export class CsvFilePipe implements PipeTransform<
  UploadedFileData | undefined,
  Buffer
> {
  transform(file: UploadedFileData | undefined): Buffer {
    if (!file || file.size === 0) {
      throw new BadRequestException('Adjunta un archivo CSV.');
    }
    if (file.size > MAX_CSV_BYTES) {
      throw new BadRequestException('El archivo no puede superar 2 MB.');
    }
    const isCsvName = file.originalname.toLowerCase().endsWith('.csv');
    if (!isCsvName || !CSV_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      throw new BadRequestException(
        'El archivo debe ser un CSV (guárdalo desde Excel como «CSV UTF-8»).',
      );
    }
    if (file.buffer.includes(0)) {
      throw new BadRequestException(
        'El archivo no es texto plano: guárdalo como CSV, no como libro de Excel.',
      );
    }
    return file.buffer;
  }
}
