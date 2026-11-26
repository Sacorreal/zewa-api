import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim } from '../../../shared/http/transforms';
import {
  PROPERTY_CODE_MAX_LENGTH,
  PropertyOccupancy,
} from '../entities/property.entity';
import { PROPERTY_STATUSES, type PropertyStatus } from '../property-status';
import { ToOccupancy } from './property-transforms';

const MAX_COEFFICIENT = 100;
const COEFFICIENT_DECIMALS = 6;
const SEARCH_MAX_LENGTH = 50;

/** `torre 1` → `TORRE 1`: torre y apartamento se comparan sin importar mayúsculas ni espacios. */
const normalizeCode = (value: unknown): unknown =>
  typeof value === 'string'
    ? value.trim().replace(/\s+/g, ' ').toUpperCase()
    : value;

/** Admite coma decimal y el símbolo `%` (`0,4523 %` → 0.4523). */
const toDecimal = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace('%', '').trim().replace(',', '.');
  return cleaned === '' ? undefined : Number(cleaned);
};

const CODE_MESSAGES = {
  tower: {
    required: 'La torre es obligatoria.',
    tooLong: `La torre no puede superar ${PROPERTY_CODE_MAX_LENGTH} caracteres.`,
  },
  unit: {
    required: 'El apartamento es obligatorio.',
    tooLong: `El apartamento no puede superar ${PROPERTY_CODE_MAX_LENGTH} caracteres.`,
  },
} as const;

/** Torre o número de la unidad (lo reutiliza la fila del censo). */
export const PropertyCode = (field: keyof typeof CODE_MESSAGES) =>
  applyDecorators(
    Transform(({ value }) => normalizeCode(value)),
    IsString({ message: CODE_MESSAGES[field].required }),
    IsNotEmpty({ message: CODE_MESSAGES[field].required }),
    MaxLength(PROPERTY_CODE_MAX_LENGTH, {
      message: CODE_MESSAGES[field].tooLong,
    }),
  );

export class PropertyDto {
  @PropertyCode('tower')
  tower: string;

  @PropertyCode('unit')
  unit: string;

  @Transform(({ value }) => toDecimal(value))
  @Max(MAX_COEFFICIENT, {
    message: `El coeficiente es un porcentaje y no puede superar ${MAX_COEFFICIENT}.`,
  })
  @IsPositive({ message: 'El coeficiente debe ser mayor que 0.' })
  // El primer error que se reporta es el del decorador más cercano a la propiedad.
  @IsNumber(
    { maxDecimalPlaces: COEFFICIENT_DECIMALS, allowNaN: false },
    {
      message: `El coeficiente debe ser un número con máximo ${COEFFICIENT_DECIMALS} decimales.`,
    },
  )
  coefficient: number;
}

export class UpdatePropertyDto extends PropertyDto {
  @IsOptional()
  @ToOccupancy()
  @IsEnum(PropertyOccupancy, {
    message: 'La ocupación debe ser propietario, arrendatario o desocupado.',
  })
  occupancy?: PropertyOccupancy;
}

export class ListPropertiesQueryDto extends PaginationQueryDto {
  /** Coincide con la torre, el apartamento o «torre apartamento». */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsIn(PROPERTY_STATUSES)
  status?: PropertyStatus;
}
