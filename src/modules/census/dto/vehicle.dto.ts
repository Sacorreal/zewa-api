import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim, TrimToNull } from '../../../shared/http/transforms';
import {
  VEHICLE_KINDS_WITHOUT_PLATE,
  VEHICLE_LIMITS,
  VehicleKind,
} from '../entities/property-vehicle.entity';
import { ToVehicleKind } from './unit-record-transforms';

const SEARCH_MAX_LENGTH = 100;
export const PLATE_PATTERN = /^[A-Z0-9]{4,10}$/;

/** `abc-123` → `ABC123`; vacío → `null`. */
export function normalizePlate(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace(/[\s.-]/g, '').toUpperCase();
  return cleaned === '' ? null : cleaned;
}

const OptionalText = (max: number, label: string) =>
  applyDecorators(
    TrimToNull(),
    IsOptional(),
    IsString({ message: `${label} no es válido.` }),
    MaxLength(max, {
      message: `${label} no puede superar ${max} caracteres.`,
    }),
  );

const requiresPlate = (kind: unknown) =>
  !VEHICLE_KINDS_WITHOUT_PLATE.includes(kind as VehicleKind);

/** Vehículo de una unidad (alta manual, edición y fila del CSV). */
export class VehicleDto {
  @ToVehicleKind()
  @IsEnum(VehicleKind, {
    message:
      'La clase de vehículo debe ser carro, moto, camioneta, bicicleta u otro.',
  })
  kind: VehicleKind;

  @OptionalText(VEHICLE_LIMITS.brand, 'La marca')
  brand?: string | null;

  @OptionalText(VEHICLE_LIMITS.model, 'El modelo')
  model?: string | null;

  @OptionalText(VEHICLE_LIMITS.color, 'El color')
  color?: string | null;

  /** Obligatoria salvo para bicicletas y otros. */
  @Transform(({ value }) => normalizePlate(value))
  @ValidateIf((dto: VehicleDto) => requiresPlate(dto.kind) || dto.plate != null)
  @Matches(PLATE_PATTERN, {
    message:
      'Indica la placa: de 4 a 10 letras o números (obligatoria para carros, motos y camionetas).',
  })
  plate?: string | null;
}

export class ListVehiclesQueryDto extends PaginationQueryDto {
  /** Coincide con la placa, la marca, el color o «agrupación unidad». */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsEnum(VehicleKind)
  kind?: VehicleKind;
}
