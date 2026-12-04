import {
  BadRequestException,
  Injectable,
  type PipeTransform,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { UploadedFileData } from '../../shared/http/uploaded-file';
import { StorageService } from '../../shared/storage';
import {
  detectImageType,
  normalizeImageMime,
} from '../../utils/image/detect-image-type';

export const MAX_LOGO_BYTES = 5 * 1024 * 1024;
/**
 * Tope de Multer un poco mayor que el permitido: así el exceso lo rechaza
 * `LogoFilePipe` con un mensaje claro, sin cargar archivos arbitrarios en memoria.
 */
export const LOGO_UPLOAD_LIMIT_BYTES = MAX_LOGO_BYTES + 1024 * 1024;
export const LOGO_FIELD = 'logo';
/**
 * Único formato del logo: PNG se ve en todos los clientes de correo (WEBP no
 * en Outlook) y es el que acepta el generador de PDF.
 */
export const LOGO_CONTENT_TYPE = 'image/png';

/** Recibe el logo opcional del campo multipart `logo`. */
export const LogoUpload = () =>
  UseInterceptors(
    FileInterceptor(LOGO_FIELD, {
      limits: { fileSize: LOGO_UPLOAD_LIMIT_BYTES, files: 1 },
    }),
  );

export interface ValidatedLogo {
  fileName: string;
  body: Buffer;
  contentType: typeof LOGO_CONTENT_TYPE;
}

/** Valida el logo opcional por tamaño y por contenido real (no por extensión). */
@Injectable()
export class LogoFilePipe implements PipeTransform<
  UploadedFileData | undefined,
  ValidatedLogo | undefined
> {
  transform(file: UploadedFileData | undefined): ValidatedLogo | undefined {
    if (!file) return undefined;
    if (file.size === 0) {
      throw new BadRequestException('El logo está vacío.');
    }
    if (file.size > MAX_LOGO_BYTES) {
      throw new BadRequestException('El logo no puede superar 5 MB.');
    }

    if (detectImageType(file.buffer) !== LOGO_CONTENT_TYPE) {
      throw new BadRequestException('El logo debe ser una imagen PNG.');
    }
    if (normalizeImageMime(file.mimetype) !== LOGO_CONTENT_TYPE) {
      throw new BadRequestException(
        'El contenido del logo no corresponde al tipo de archivo declarado.',
      );
    }

    return {
      fileName: file.originalname,
      body: file.buffer,
      contentType: LOGO_CONTENT_TYPE,
    };
  }
}

/** Logos de conjuntos en el storage existente (categoría `branding`, públicos). */
@Injectable()
export class TenantLogoStorage {
  constructor(private readonly storage: StorageService) {}

  async upload(tenantId: string, logo: ValidatedLogo): Promise<string> {
    const { key } = await this.storage.upload({
      tenantId,
      category: 'branding',
      visibility: 'public',
      ...logo,
    });
    return key;
  }

  /** URL pública, o `null` para que el frontend muestre la imagen de ZEWA. */
  async urlFor(tenantId: string, key: string | null): Promise<string | null> {
    return key ? this.storage.getAccessUrl(tenantId, key, 'public') : null;
  }

  withUploadRollback<T>(
    tenantId: string,
    uploadedKey: string | null,
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.storage.withUploadRollback(
      tenantId,
      uploadedKey ? [uploadedKey] : [],
      operation,
    );
  }

  removeQuietly(tenantId: string, key: string | null): Promise<void> {
    return this.storage.removeQuietly(tenantId, key);
  }
}
