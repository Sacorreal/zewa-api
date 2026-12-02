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
