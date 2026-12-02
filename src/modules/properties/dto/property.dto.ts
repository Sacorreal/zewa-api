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

/** `torre 1` → `TORRE 1`: agrupación y unidad se comparan sin importar mayúsculas ni espacios. */
const normalizeCode = (value: unknown): unknown =>
  typeof value === 'string'
    ? value.trim().replace(/\s+/g, ' ').toUpperCase()
    : value;

/** Admite coma decimal y el símbolo `%` (`0,4523 %` → 0.4523); vacío → `null` (sin coeficiente). */
const toDecimal = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace('%', '').trim().replace(',', '.');
  return cleaned === '' ? null : Number(cleaned);
};

const CODE_MESSAGES = {
  section: {
    required: 'La agrupación es obligatoria.',
    tooLong: `La agrupación no puede superar ${PROPERTY_CODE_MAX_LENGTH} caracteres.`,
  },
  unit: {
    required: 'La unidad es obligatoria.',
    tooLong: `La unidad no puede superar ${PROPERTY_CODE_MAX_LENGTH} caracteres.`,
  },
} as const;

/** Agrupación o número de la unidad (lo reutiliza la fila del censo). */
export const PropertyCode = (field: keyof typeof CODE_MESSAGES) =>
  applyDecorators(
    Transform(({ value }) => normalizeCode(value)),
    IsString({ message: CODE_MESSAGES[field].required }),
    IsNotEmpty({ message: CODE_MESSAGES[field].required }),
    MaxLength(PROPERTY_CODE_MAX_LENGTH, {
      message: CODE_MESSAGES[field].tooLong,
    }),
  );

/**
 * Coeficiente de copropiedad en porcentaje (acepta coma decimal y `%`).
 * Opcional: `null` o vacío deja el inmueble sin coeficiente.
 */
const Coefficient = () =>
  // `applyDecorators` aplica en orden inverso al apilado: el primero es el
  // más cercano a la propiedad y su error es el que se reporta primero.
  applyDecorators(
    IsOptional(),
    IsNumber(
      { maxDecimalPlaces: COEFFICIENT_DECIMALS, allowNaN: false },
      {
        message: `El coeficiente debe ser un número con máximo ${COEFFICIENT_DECIMALS} decimales.`,
      },
    ),
    IsPositive({ message: 'El coeficiente debe ser mayor que 0.' }),
    Max(MAX_COEFFICIENT, {
      message: `El coeficiente es un porcentaje y no puede superar ${MAX_COEFFICIENT}.`,
    }),
    Transform(({ value }) => toDecimal(value)),
  );

/**
 * Unidad de la estructura del conjunto (fila del CSV del SUPERADMIN). La
 * agrupación es opcional aquí: `UnitLocationCsv` la exige según el esquema.
 */
export class PropertyUnitDto {
  @IsOptional()
  @PropertyCode('section')
  section: string | null;

  @PropertyCode('unit')
  unit: string;
}

/** Fila de la carga de coeficientes: la unidad debe existir en la estructura. */
export class PropertyCoefficientRowDto extends PropertyUnitDto {
  @Coefficient()
  coefficient?: number | null;
}

/** El administrador solo completa coeficiente y ocupación; la ubicación no cambia. */
export class UpdatePropertyDto {
  /** Sin enviar no cambia; `null` lo borra. */
  @Coefficient()
  coefficient?: number | null;

  @IsOptional()
  @ToOccupancy()
  @IsEnum(PropertyOccupancy, {
    message: 'La ocupación debe ser propietario, arrendatario o desocupado.',
  })
  occupancy?: PropertyOccupancy;
}

export class ListPropertiesQueryDto extends PaginationQueryDto {
  /** Coincide con la agrupación, la unidad o «agrupación unidad». */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsIn(PROPERTY_STATUSES)
  status?: PropertyStatus;
}
