import { addDays, calendarDate, weekdayOf } from './calendar-date';

const MONDAY = 1;

/** Festivos de fecha fija: no se trasladan. */
const FIXED_HOLIDAYS: readonly [month: number, day: number][] = [
  [1, 1],
  [5, 1],
  [7, 20],
  [8, 7],
  [12, 8],
  [12, 25],
];

/** Ley 51 de 1983 (Ley Emiliani): se trasladan al lunes siguiente. */
const EMILIANI_HOLIDAYS: readonly [month: number, day: number][] = [
  [1, 6],
  [3, 19],
  [6, 29],
  [8, 15],
  [10, 12],
  [11, 1],
  [11, 11],
];

/** Días después del domingo de Pascua; los trasladables caen en lunes. */
const EASTER_OFFSETS = {
  holyThursday: -3,
  goodFriday: -2,
  ascension: 43,
  corpusChristi: 64,
  sacredHeart: 71,
} as const;

/** Domingo de Pascua (algoritmo anónimo gregoriano de Meeus/Jones/Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return calendarDate(year, month, day);
}

/** El mismo día si ya es lunes; si no, el lunes siguiente. */
export function movedToMonday(date: string): string {
  const offset = (MONDAY - weekdayOf(date) + 7) % 7;
  return addDays(date, offset);
}

const cache = new Map<number, ReadonlySet<string>>();

/**
 * Festivos oficiales de Colombia de un año, calculados sin servicios externos.
 * Es el único calendario que usan los cómputos de días hábiles.
 */
export function colombianHolidays(year: number): ReadonlySet<string> {
  const cached = cache.get(year);
  if (cached) return cached;

  const easter = easterSunday(year);
  const holidays = new Set<string>([
    ...FIXED_HOLIDAYS.map(([month, day]) => calendarDate(year, month, day)),
    ...EMILIANI_HOLIDAYS.map(([month, day]) =>
      movedToMonday(calendarDate(year, month, day)),
    ),
    addDays(easter, EASTER_OFFSETS.holyThursday),
    addDays(easter, EASTER_OFFSETS.goodFriday),
    addDays(easter, EASTER_OFFSETS.ascension),
    addDays(easter, EASTER_OFFSETS.corpusChristi),
    addDays(easter, EASTER_OFFSETS.sacredHeart),
  ]);
  cache.set(year, holidays);
  return holidays;
}

export const isColombianHoliday = (date: string): boolean =>
  colombianHolidays(Number(date.slice(0, 4))).has(date);
