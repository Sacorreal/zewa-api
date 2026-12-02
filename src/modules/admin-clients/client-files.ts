import {
  Injectable,
  type PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { CsvFilePipe } from '../../shared/csv';
import type { UploadedFileData } from '../../shared/http/uploaded-file';
import {
  DOCUMENT_UPLOAD_LIMIT_BYTES,
  MAX_DOCUMENTS_PER_UPLOAD,
  validateDocumentFile,
  type ValidatedDocumentFile,
} from '../context-documents/document-file';
import {
  LOGO_FIELD,
  LogoFilePipe,
  type ValidatedLogo,
} from '../tenants/tenant-logo';

export const DOCUMENTS_FIELD = 'documents';
export const STRUCTURE_FIELD = 'structure';

type RawClientFiles = Partial<
  Record<
    typeof LOGO_FIELD | typeof DOCUMENTS_FIELD | typeof STRUCTURE_FIELD,
    UploadedFileData[]
  >
>;

export interface ClientFiles {
  logo?: ValidatedLogo;
  /** Sin nombre todavía: se emparejan con `documentNames` del cuerpo. */
  documents: ValidatedDocumentFile[];
  /** CSV con la estructura del conjunto (columnas según su esquema de ubicación). */
  structure?: Buffer;
}

/**
 * Archivos al crear un cliente: `logo`, hasta 10 `documents` y el CSV de la
 * estructura (`structure`).
 * Multer usa el tope del archivo más grande; cada validación aplica después
 * su propio límite.
 */
export const ClientFilesUpload = () =>
  UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: LOGO_FIELD, maxCount: 1 },
        { name: DOCUMENTS_FIELD, maxCount: MAX_DOCUMENTS_PER_UPLOAD },
        { name: STRUCTURE_FIELD, maxCount: 1 },
      ],
      {
        limits: {
          fileSize: DOCUMENT_UPLOAD_LIMIT_BYTES,
          files: MAX_DOCUMENTS_PER_UPLOAD + 2,
        },
      },
    ),
  );

@Injectable()
export class ClientFilesPipe implements PipeTransform<
  RawClientFiles | undefined,
  ClientFiles
> {
  private readonly logo = new LogoFilePipe();
  private readonly csv = new CsvFilePipe();

  transform(files: RawClientFiles | undefined): ClientFiles {
    const structure = files?.structure?.[0];
    return {
      logo: this.logo.transform(files?.logo?.[0]),
      documents: (files?.documents ?? []).map(validateDocumentFile),
      structure: structure ? this.csv.transform(structure) : undefined,
    };
  }
}
