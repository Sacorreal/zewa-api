/**
 * Aritmética de fechas calendario `AAAA-MM-DD` (las de las columnas `date`),
 * sin hora ni zona horaria: se opera en UTC para que nunca haya corrimientos.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseCalendarDate(date: string): Date {
  const match = CALENDAR_DATE.exec(date);
  if (!match) throw new Error(`Fecha calendario inválida: "${date}".`);
  const [, year, month, day] = match;
  const parsed = new Date(Date.UTC(+year, +month - 1, +day));
  if (parsed.getUTCDate() !== +day) {
    throw new Error(`Fecha calendario inválida: "${date}".`);
  }
  return parsed;
}

export const toCalendarDate = (date: Date): string =>
  date.toISOString().slice(0, 10);

export const calendarDate = (
  year: number,
  month: number,
  day: number,
): string => toCalendarDate(new Date(Date.UTC(year, month - 1, day)));

export const addDays = (date: string, days: number): string =>
  toCalendarDate(new Date(parseCalendarDate(date).getTime() + days * DAY_MS));

/** 0 = domingo … 6 = sábado. */
export const weekdayOf = (date: string): number =>
  parseCalendarDate(date).getUTCDay();

/** Días calendario de `from` a `to` (negativo si `to` es anterior). */
export const daysBetween = (from: string, to: string): number =>
  Math.round(
    (parseCalendarDate(to).getTime() - parseCalendarDate(from).getTime()) /
      DAY_MS,
  );

/**
 * Suma meses de fecha a fecha. Si el mes de destino no tiene ese día (31 de
 * enero + 1 mes), vence el último día de ese mes.
 */
export function addCalendarMonths(date: string, months: number): string {
  const source = parseCalendarDate(date);
  const target = new Date(
    Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + months, 1),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(source.getUTCDate(), lastDay));
  return toCalendarDate(target);
}
