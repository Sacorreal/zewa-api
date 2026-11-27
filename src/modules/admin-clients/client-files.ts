import {
  Injectable,
  type PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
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

type RawClientFiles = Partial<
  Record<typeof LOGO_FIELD | typeof DOCUMENTS_FIELD, UploadedFileData[]>
>;

export interface ClientFiles {
  logo?: ValidatedLogo;
  /** Sin nombre todavía: se emparejan con `documentNames` del cuerpo. */
  documents: ValidatedDocumentFile[];
}

/**
 * Archivos opcionales al crear un cliente: `logo` y hasta 10 `documents`.
 * Multer usa el tope del archivo más grande; cada validación aplica después
 * su propio límite.
 */
export const ClientFilesUpload = () =>
  UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: LOGO_FIELD, maxCount: 1 },
        { name: DOCUMENTS_FIELD, maxCount: MAX_DOCUMENTS_PER_UPLOAD },
      ],
      {
        limits: {
          fileSize: DOCUMENT_UPLOAD_LIMIT_BYTES,
          files: MAX_DOCUMENTS_PER_UPLOAD + 1,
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

  transform(files: RawClientFiles | undefined): ClientFiles {
    return {
      logo: this.logo.transform(files?.logo?.[0]),
      documents: (files?.documents ?? []).map(validateDocumentFile),
    };
  }
}
