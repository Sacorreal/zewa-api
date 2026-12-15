import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

/**
 * Máximo de parqueaderos privados por unidad que admite la estructura del
 * conjunto (0 = el conjunto no registra parqueaderos). Lo fija el SUPERADMIN.
 */
export const PARKINGS_PER_UNIT = { min: 0, max: 10, default: 1 } as const;

const RANGE_MESSAGE = `Los parqueaderos por unidad deben ser un número entero entre ${PARKINGS_PER_UNIT.min} y ${PARKINGS_PER_UNIT.max}.`;

/** Campo de los formularios del cliente (en multipart llega como texto). */
export const ParkingsPerUnitField = () =>
  applyDecorators(
    Type(() => Number),
    IsInt({ message: RANGE_MESSAGE }),
    Min(PARKINGS_PER_UNIT.min, { message: RANGE_MESSAGE }),
    Max(PARKINGS_PER_UNIT.max, { message: RANGE_MESSAGE }),
  );
