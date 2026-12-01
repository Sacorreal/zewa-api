import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim } from '../../../shared/http/transforms';
import {
  ASSEMBLY_DOCUMENT_NAME_MAX_LENGTH,
  AssemblyDocumentType,
} from '../entities/assembly-document.entity';
import { ASSEMBLY_UPLOAD_LIMITS } from '../entities/assembly-upload.entity';
import { AssemblyStatus, AssemblyType } from '../entities/assembly.entity';

const SEARCH_MAX_LENGTH = 50;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'La fecha debe tener el formato AAAA-MM-DD.';
const TYPE_MESSAGE = 'El tipo debe ser ordinaria o extraordinaria.';

export class AssemblyDto {
  @IsIn(Object.values(AssemblyType), { message: TYPE_MESSAGE })
  type: AssemblyType;

  @Matches(DATE_ONLY, { message: DATE_MESSAGE })
  @IsDateString({ strict: true }, { message: DATE_MESSAGE })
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

/** Poder de un inmueble elegido de la estructura del conjunto (torre y apartamento). */
export class RequestProxyUploadDto extends FileUploadRequestDto {
  @IsUUID('all', { message: 'Elige la torre y el apartamento.' })
  propertyId: string;
}
