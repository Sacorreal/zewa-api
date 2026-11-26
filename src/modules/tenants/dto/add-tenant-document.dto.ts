import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../shared/http/transforms';
import { TENANT_DOCUMENT_LIMITS } from '../entities/tenant-document.entity';

/** Nombre del documento de contexto que acompaña al archivo `file`. */
export class AddTenantDocumentDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el nombre del documento.' })
  @MaxLength(TENANT_DOCUMENT_LIMITS.name, {
    message: `El nombre del documento no puede superar ${TENANT_DOCUMENT_LIMITS.name} caracteres.`,
  })
  name: string;
}
