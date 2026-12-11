import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim } from '../../../shared/http/transforms';
import {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../entities/sanction-process.entity';

const SEARCH_MAX_LENGTH = 80;
export const MAX_SANCTION_NUMBER = 999_999;
const TYPE_MESSAGE =
  'Elige el tipo de proceso: convivencia (PSC) o asamblea (IPA).';

export class CreateSanctionProcessDto {
  @IsIn(Object.values(SanctionProcessType), { message: TYPE_MESSAGE })
  type: SanctionProcessType;

  @IsUUID('all', { message: 'Elige la unidad.' })
  propertyId: string;
}

export class ListSanctionProcessesQueryDto extends PaginationQueryDto {
  /** Coincide con el código (`NDP-PSC-21301-2026-1`). */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsIn(Object.values(SanctionProcessType))
  type?: SanctionProcessType;

  @IsOptional()
  @IsIn(Object.values(SanctionProcessStatus))
  status?: SanctionProcessStatus;

  /** Historial de una unidad privada. */
  @IsOptional()
  @IsUUID('all', { message: 'La unidad no es válida.' })
  propertyId?: string;
}

export class SanctionTypeParamDto {
  @IsIn(Object.values(SanctionProcessType), { message: TYPE_MESSAGE })
  type: SanctionProcessType;
}

export class ConfigureSanctionNumberingDto {
  @Type(() => Number)
  @IsInt({ message: 'El consecutivo debe ser un número entero.' })
  @Min(1, { message: 'El consecutivo empieza en 1.' })
  @Max(MAX_SANCTION_NUMBER, {
    message: `El consecutivo no puede superar ${MAX_SANCTION_NUMBER}.`,
  })
  nextNumber: number;
}
