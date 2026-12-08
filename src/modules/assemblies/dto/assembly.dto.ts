import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import { Trim } from '../../../shared/http/transforms';
import {
  ASSEMBLY_DOCUMENT_NAME_MAX_LENGTH,
  AssemblyDocumentType,
} from '../entities/assembly-document.entity';
import { ASSEMBLY_UPLOAD_LIMITS } from '../entities/assembly-upload.entity';
import { AssemblyStatus, AssemblyType } from '../entities/assembly.entity';

const SEARCH_MAX_LENGTH = 50;
const TYPE_MESSAGE = 'El tipo debe ser ordinaria o extraordinaria.';

export class AssemblyDto {
  @IsIn(Object.values(AssemblyType), { message: TYPE_MESSAGE })
  type: AssemblyType;

  @IsCalendarDate()
  heldOn: string;
}

export class ListAssembliesQueryDto extends PaginationQueryDto {
  /** Coincide con el código (`ASM-2026-001`). */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsIn(Object.values(AssemblyType))
  type?: AssemblyType;

  @IsOptional()
  @IsIn(Object.values(AssemblyStatus))
  status?: AssemblyStatus;
}

/** Archivo declarado para la subida directa: viaja del navegador al storage. */
abstract class FileUploadRequestDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Falta el nombre del archivo.' })
  @MaxLength(ASSEMBLY_UPLOAD_LIMITS.fileName)
  fileName: string;

  /** Vacío si el navegador no reconoce el formato. */
  @IsOptional()
  @IsString()
  @MaxLength(ASSEMBLY_UPLOAD_LIMITS.contentType)
  contentType?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'El archivo está vacío.' })
  sizeBytes: number;
}

export class RequestDocumentUploadDto extends FileUploadRequestDto {
  @IsIn(Object.values(AssemblyDocumentType), {
    message: 'Tipo de documento desconocido.',
  })
  type: AssemblyDocumentType;

  /** Nombre del anexo. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(ASSEMBLY_DOCUMENT_NAME_MAX_LENGTH)
  name?: string;
}

/** Poder de un inmueble elegido de la estructura del conjunto (unidad). */
export class RequestProxyUploadDto extends FileUploadRequestDto {
  @IsUUID('all', { message: 'Elige la unidad.' })
  propertyId: string;
}
