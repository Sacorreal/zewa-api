import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../shared/http/transforms';
import { CONTEXT_DOCUMENT_LIMITS } from '../context-document';

/** Nuevo nombre del documento; el archivo de reemplazo llega en `file` (opcional). */
export class UpdateContextDocumentDto {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del documento no puede quedar vacío.' })
  @MaxLength(CONTEXT_DOCUMENT_LIMITS.name, {
    message: `El nombre del documento no puede superar ${CONTEXT_DOCUMENT_LIMITS.name} caracteres.`,
  })
  name?: string;
}
