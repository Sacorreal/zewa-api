import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim, TrimToNull } from '../../../shared/http/transforms';
import {
  AGENCY_NAME_MAX_LENGTH,
  MONTHLY_FEE_MAX_DIGITS,
  PROPERTY_CODE_MAX_LENGTH,
  PropertyOccupancy,
} from '../entities/property.entity';
import { PROPERTY_STATUSES, type PropertyStatus } from '../property-status';
import { ToOccupancy, ToYesNo } from './property-transforms';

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

/**
 * Pesos enteros con separador de miles opcional (`$ 350.000`, `350,000` o
 * `350000` → 350000); vacío → `null`. Cualquier otra forma (p. ej. con
 * decimales) queda como `NaN` para que la validación la rechace.
 */
const PESOS_PATTERN = /^(\d+|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$/;
const toPesos = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace('$', '').replace(/\s+/g, '');
  if (cleaned === '') return null;
  return PESOS_PATTERN.test(cleaned)
    ? Number(cleaned.replace(/[.,]/g, ''))
    : Number.NaN;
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

/** Expensa común mensual en pesos enteros; `null` o vacío la deja sin registrar. */
const MonthlyFee = () =>
  applyDecorators(
    IsOptional(),
    IsInt({
      message:
        'La expensa común debe ser un valor en pesos, sin decimales (p. ej. 350.000).',
    }),
    IsPositive({ message: 'La expensa común debe ser mayor que 0.' }),
    Max(10 ** MONTHLY_FEE_MAX_DIGITS - 1, {
      message: 'La expensa común es demasiado alta.',
    }),
    Transform(({ value }) => toPesos(value)),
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

/** Número de parqueadero (`p-12` → `P-12`); vacío → `null` (sin parqueadero). */
const ParkingNumber = () =>
  applyDecorators(
    IsOptional(),
    IsString({ message: 'El número de parqueadero no es válido.' }),
    MaxLength(PROPERTY_CODE_MAX_LENGTH, {
      message: `El número de parqueadero no puede superar ${PROPERTY_CODE_MAX_LENGTH} caracteres.`,
    }),
    Transform(({ value }) => {
      const normalized = normalizeCode(value);
      return normalized === '' ? null : normalized;
    }),
  );

/** Fila del CSV de la estructura: la unidad y, opcionales, su coeficiente y su expensa común. */
export class PropertyStructureRowDto extends PropertyUnitDto {
  @Coefficient()
  coefficient?: number | null;

  @MonthlyFee()
  monthlyFee?: number | null;
}

/** Celdas de un parqueadero en una fila del CSV de la estructura (vacías = sin parqueadero). */
export class ParkingSlotRowDto {
  @ParkingNumber()
  number?: string | null;

  @Coefficient()
  coefficient?: number | null;
}

/** Fila de la carga de inmuebles: la unidad debe existir en la estructura. */
export class PropertyMonthlyFeeRowDto extends PropertyUnitDto {
  @MonthlyFee()
  monthlyFee?: number | null;
}

/**
 * Ocupación e inmobiliaria del inmueble, comunes al formulario y a cualquier
 * fila del CSV del censo (todas las filas de una unidad deben coincidir).
 */
export class PropertyHouseholdDto {
  @IsOptional()
  @ToOccupancy()
  @IsEnum(PropertyOccupancy, {
    message: 'La ocupación debe ser propietario, arrendatario o desocupado.',
  })
  occupancy?: PropertyOccupancy;

  /** «Inmobiliaria SI/NO» del censo. */
  @IsOptional()
  @ToYesNo()
  @IsBoolean({ message: 'Indica SI o NO para la inmobiliaria.' })
  managedByAgency?: boolean;

  /** Sin enviar no cambia; `null` o vacío lo borra. */
  @TrimToNull()
  @IsOptional()
  @IsString({ message: 'El nombre de la inmobiliaria no es válido.' })
  @MaxLength(AGENCY_NAME_MAX_LENGTH, {
    message: `El nombre de la inmobiliaria no puede superar ${AGENCY_NAME_MAX_LENGTH} caracteres.`,
  })
  agencyName?: string | null;
}

/** El administrador completa coeficiente, expensa común, ocupación e inmobiliaria; la ubicación no cambia. */
export class UpdatePropertyDto extends PropertyHouseholdDto {
  /** Sin enviar no cambia; `null` lo borra. */
  @Coefficient()
  coefficient?: number | null;

  /** Sin enviar no cambia; `null` la borra. Acepta número o texto (`$ 350.000`). */
  @MonthlyFee()
  monthlyFee?: number | null;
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
