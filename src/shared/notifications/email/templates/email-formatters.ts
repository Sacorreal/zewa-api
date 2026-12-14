const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

/** Fecha y hora legibles en hora de Colombia. */
export function formatDateTime(date: Date): string {
  return DATE_TIME_FORMATTER.format(date);
}

const LONG_DATE_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'long',
  timeZone: 'America/Bogota',
});

const TIME_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

/** Fecha larga en hora de Colombia («20 de diciembre de 2026»). */
export function formatLongDate(date: Date): string {
  return LONG_DATE_FORMATTER.format(date);
}

/** Hora en Colombia («6:00 p. m.»). */
export function formatTime(date: Date): string {
  return TIME_FORMATTER.format(date);
}
