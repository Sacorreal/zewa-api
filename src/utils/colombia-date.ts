/** `AAAA-MM-DD` en la zona horaria de Colombia (en-CA usa ese formato). */
const COLOMBIA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Fecha calendario de hoy en Colombia, como la guardan las columnas `date`. */
export const todayInColombia = (now: Date = new Date()): string =>
  COLOMBIA_DATE.format(now);

/** Fecha calendario en Colombia de un instante (p. ej. la respuesta a un correo). */
export const colombiaDateOf = (instant: Date): string =>
  COLOMBIA_DATE.format(instant);

/** Año calendario en Colombia de un instante (los consecutivos anuales reinician el 1.º de enero). */
export const colombiaYearOf = (instant: Date = new Date()): number =>
  Number(COLOMBIA_DATE.format(instant).slice(0, 4));

const COLOMBIA_DATE_TIME = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

/** Fecha y hora legibles en hora de Colombia («14 de diciembre de 2026, 3:00 p. m.»). */
export const formatColombiaDateTime = (instant: Date): string =>
  COLOMBIA_DATE_TIME.format(instant);
