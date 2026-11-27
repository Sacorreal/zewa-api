import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../shared/http/transforms';
import { CONTEXT_DOCUMENT_LIMITS } from '../context-document';

/** Nombre del documento de contexto que acompaña al archivo `file`. */
export class AddContextDocumentDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el nombre del documento.' })
  @MaxLength(CONTEXT_DOCUMENT_LIMITS.name, {
    message: `El nombre del documento no puede superar ${CONTEXT_DOCUMENT_LIMITS.name} caracteres.`,
  })
  name: string;
}
