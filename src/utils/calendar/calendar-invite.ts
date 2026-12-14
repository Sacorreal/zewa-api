/**
 * Invitación de calendario iCalendar (RFC 5545) sin dependencias: la abre
 * cualquier cliente de correo o calendario. `REQUEST` agrega o actualiza el
 * evento; `CANCEL` con el mismo `uid` y un `sequence` mayor lo retira.
 */
export type CalendarMethod = 'REQUEST' | 'CANCEL';

export interface CalendarPerson {
  name: string;
  email: string;
}

export interface CalendarInvite {
  uid: string;
  method: CalendarMethod;
  sequence: number;
  start: Date;
  durationMinutes: number;
  summary: string;
  description?: string | null;
  location?: string | null;
  url?: string | null;
  organizer: CalendarPerson;
  attendee?: CalendarPerson | null;
  /** Fecha de generación (`DTSTAMP`); por defecto, ahora. */
  stamp?: Date;
}

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const PRODUCT_ID = '-//ZEWA//Sesiones del Consejo//ES';

/** Fecha en UTC con el formato `AAAAMMDDTHHMMSSZ`. */
export const formatCalendarDate = (date: Date): string =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Escapa un valor de texto (`\`, `;`, `,` y saltos de línea). */
export const escapeCalendarText = (value: string): string =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

/** Valor de un parámetro (p. ej. `CN`): entre comillas y sin caracteres que lo rompan. */
const quoteParameter = (value: string): string =>
  `"${value.replace(/["\r\n]/g, ' ').trim()}"`;

/**
 * Pliega una línea a 75 octetos (UTF-8) por línea, sin partir un carácter:
 * las líneas de continuación empiezan con un espacio.
 */
export function foldCalendarLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    const limit = parts.length ? MAX_LINE_OCTETS - 1 : MAX_LINE_OCTETS;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** `ORGANIZER` o `ATTENDEE` con sus parámetros (`ROLE=...`) y el nombre visible. */
const person = (
  property: string,
  { name, email }: CalendarPerson,
  parameters: string[] = [],
): string =>
  [property, ...parameters, `CN=${quoteParameter(name)}`].join(';') +
  `:mailto:${email}`;

export function buildCalendarInvite(invite: CalendarInvite): string {
  const end = new Date(
    invite.start.getTime() + invite.durationMinutes * 60_000,
  );
  const cancelled = invite.method === 'CANCEL';
  const optional = (name: string, value?: string | null): string[] =>
    value ? [`${name}:${escapeCalendarText(value)}`] : [];

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODUCT_ID}`,
    'CALSCALE:GREGORIAN',
    `METHOD:${invite.method}`,
    'BEGIN:VEVENT',
    `UID:${invite.uid}`,
    `SEQUENCE:${invite.sequence}`,
    `DTSTAMP:${formatCalendarDate(invite.stamp ?? new Date())}`,
    `DTSTART:${formatCalendarDate(invite.start)}`,
    `DTEND:${formatCalendarDate(end)}`,
    `SUMMARY:${escapeCalendarText(invite.summary)}`,
    ...optional('DESCRIPTION', invite.description),
    ...optional('LOCATION', invite.location),
    ...(invite.url ? [`URL:${invite.url}`] : []),
    person('ORGANIZER', invite.organizer),
    ...(invite.attendee
      ? [person('ATTENDEE', invite.attendee, ['ROLE=REQ-PARTICIPANT'])]
      : []),
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldCalendarLine).join(CRLF) + CRLF;
}

/** Tipo MIME del adjunto, con el método para que el cliente lo trate como invitación. */
export const calendarContentType = (method: CalendarMethod): string =>
  `text/calendar; charset=utf-8; method=${method}`;
