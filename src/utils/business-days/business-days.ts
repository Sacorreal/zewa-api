import { addCalendarMonths, addDays, weekdayOf } from './calendar-date';
import { isColombianHoliday } from './colombian-holidays';

const SATURDAY = 6;
const SUNDAY = 0;

/** Lunes a viernes que no sea festivo en Colombia. */
export function isBusinessDay(date: string): boolean {
  const weekday = weekdayOf(date);
  return (
    weekday !== SATURDAY && weekday !== SUNDAY && !isColombianHoliday(date)
  );
}

/** La misma fecha si es hábil; si no, el siguiente día hábil. */
export function nextBusinessDayOnOrAfter(date: string): string {
  let current = date;
  while (!isBusinessDay(current)) current = addDays(current, 1);
  return current;
}

/**
 * Fecha en que vence un término de `days` días hábiles contado desde `from`:
 * el término empieza a correr el día hábil siguiente, así que el resultado es
 * el `days`-ésimo día hábil posterior a `from`.
 */
export function addBusinessDays(from: string, days: number): string {
  let current = from;
  let remaining = days;
  while (remaining > 0) {
    current = addDays(current, 1);
    if (isBusinessDay(current)) remaining -= 1;
  }
  return current;
}

/** Cuenta hacia atrás: el `days`-ésimo día hábil anterior a `from`. */
export function subtractBusinessDays(from: string, days: number): string {
  let current = from;
  let remaining = days;
  while (remaining > 0) {
    current = addDays(current, -1);
    if (isBusinessDay(current)) remaining -= 1;
  }
  return current;
}

/**
 * Término en meses calendario (Código de Régimen Político y Municipal, art.
 * 62): de fecha a fecha y, si vence en un día no hábil, pasa al siguiente
 * día hábil.
 */
export const addCalendarMonthsToBusinessDay = (
  from: string,
  months: number,
): string => nextBusinessDayOnOrAfter(addCalendarMonths(from, months));

/**
 * Días hábiles que quedan desde `today` (excluido) hasta `deadline`
 * (incluido). 0 si vence hoy o ya venció.
 */
export function businessDaysUntil(today: string, deadline: string): number {
  let count = 0;
  let current = today;
  while (current < deadline) {
    current = addDays(current, 1);
    if (isBusinessDay(current)) count += 1;
  }
  return count;
}
