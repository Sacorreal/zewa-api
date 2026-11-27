import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim } from '../../../shared/http/transforms';
import {
  ASSEMBLY_DOCUMENT_LIMITS,
  AssemblyDocumentType,
} from '../entities/assembly-document.entity';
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

/** Solicitud de subida directa: el archivo viaja del navegador al storage. */
export class RequestDocumentUploadDto {
  @IsIn(Object.values(AssemblyDocumentType), {
    message: 'Tipo de documento desconocido.',
  })
  type: AssemblyDocumentType;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Falta el nombre del archivo.' })
  @MaxLength(ASSEMBLY_DOCUMENT_LIMITS.fileName)
  fileName: string;

  /** Vacío si el navegador no reconoce el formato. */
  @IsOptional()
  @IsString()
  @MaxLength(ASSEMBLY_DOCUMENT_LIMITS.contentType)
  contentType?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'El archivo está vacío.' })
  sizeBytes: number;

  /** Nombre del anexo. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(ASSEMBLY_DOCUMENT_LIMITS.name)
  name?: string;
}
