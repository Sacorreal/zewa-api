import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, ValidateBy } from 'class-validator';
import { todayInColombia } from '../../../utils/colombia-date';
import { IsCalendarDate, isCalendarDate } from './is-calendar-date.validator';

const DAY_MONTH_YEAR = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/;

/**
 * `31/12/2020` (como la escribe Excel en es-CO) o `2020-12-31` →
 * `2020-12-31`; vacío → `null`. Otras formas quedan para que la validación
 * las rechace.
 */
export function toCalendarDate(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const match = DAY_MONTH_YEAR.exec(trimmed);
  if (!match) return trimmed;
  const [, day, month, year] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

const notAfterToday = (value: unknown): boolean =>
  !isCalendarDate(value) || value <= todayInColombia();

/** Fecha opcional que ya ocurrió (o es hoy, en Colombia): nacimiento, llegada... */
export const PastCalendarDateField = (label: string) =>
  applyDecorators(
    Transform(({ value }) => toCalendarDate(value)),
    IsOptional(),
    IsCalendarDate({
      message: `${label}: usa el formato AAAA-MM-DD o DD/MM/AAAA.`,
    }),
    ValidateBy({
      name: 'notAfterToday',
      validator: {
        validate: notAfterToday,
        defaultMessage: () => `${label} no puede ser una fecha futura.`,
      },
    }),
  );
