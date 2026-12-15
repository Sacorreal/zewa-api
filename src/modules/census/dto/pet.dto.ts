import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim, TrimToNull } from '../../../shared/http/transforms';
import { PET_LIMITS, PetKind } from '../entities/property-pet.entity';
import { ToPetKind } from './unit-record-transforms';

const SEARCH_MAX_LENGTH = 100;
const QUANTITY_MESSAGE = `La cantidad debe ser un número entero entre 1 y ${PET_LIMITS.maxQuantity}.`;

/** `"2"` → 2; vacío → `undefined` (una mascota). */
const toQuantity = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : Number(trimmed);
};

/** Mascota (o grupo de la misma clase) de una unidad (alta manual, edición y fila del CSV). */
export class PetDto {
  @ToPetKind()
  @IsEnum(PetKind, {
    message: 'El tipo de mascota debe ser perro, gato, ave, pez u otro.',
  })
  kind: PetKind;

  @TrimToNull()
  @IsOptional()
  @IsString({ message: 'La raza no es válida.' })
  @MaxLength(PET_LIMITS.breed, {
    message: `La raza no puede superar ${PET_LIMITS.breed} caracteres.`,
  })
  breed?: string | null;

  @TrimToNull()
  @IsOptional()
  @IsString({ message: 'El nombre no es válido.' })
  @MaxLength(PET_LIMITS.name, {
    message: `El nombre no puede superar ${PET_LIMITS.name} caracteres.`,
  })
  name?: string | null;

  /** Sin enviar: 1. */
  @Transform(toQuantity)
  @IsOptional()
  @IsInt({ message: QUANTITY_MESSAGE })
  @Min(1, { message: QUANTITY_MESSAGE })
  @Max(PET_LIMITS.maxQuantity, { message: QUANTITY_MESSAGE })
  quantity?: number;
}

export class ListPetsQueryDto extends PaginationQueryDto {
  /** Coincide con el nombre, la raza o «agrupación unidad». */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsEnum(PetKind)
  kind?: PetKind;
}
