import {
  buildCalendarInvite,
  calendarContentType,
  escapeCalendarText,
  foldCalendarLine,
  formatCalendarDate,
} from './calendar-invite';

const base = {
  uid: 'sesion-123@zewa',
  sequence: 0,
  start: new Date('2026-12-20T23:00:00Z'),
  durationMinutes: 120,
  summary: 'Sesión ordinaria del Consejo de Conjunto Los Pinos',
  organizer: { name: 'Conjunto Los Pinos', email: 'admin@pinos.test' },
  attendee: { name: 'Marta Ríos', email: 'marta@pinos.test' },
  stamp: new Date('2026-12-14T15:00:00Z'),
};

const unfold = (ics: string) => ics.replace(/\r\n /g, '');

describe('calendar-invite', () => {
  it('formatea fechas en UTC', () => {
    expect(formatCalendarDate(new Date('2026-12-20T23:00:00.000Z'))).toBe(
      '20261220T230000Z',
    );
  });

  it('escapa los caracteres especiales del texto', () => {
    expect(escapeCalendarText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
  });

  it('pliega las líneas a 75 octetos sin partir caracteres', () => {
    const line = `DESCRIPTION:${'ñ'.repeat(100)}`;
    const folded = foldCalendarLine(line);
    for (const part of folded.split('\r\n')) {
      expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });

  it('arma una invitación REQUEST con inicio, fin, lugar y asistentes', () => {
    const ics = buildCalendarInvite({
      ...base,
      method: 'REQUEST',
      description: 'Objeto: aprobar el presupuesto, revisar obras',
      location: 'Salón comunal',
    });
    expect(ics.endsWith('\r\n')).toBe(true);
    const text = unfold(ics);
    expect(text).toContain('METHOD:REQUEST');
    expect(text).toContain('UID:sesion-123@zewa');
    expect(text).toContain('DTSTART:20261220T230000Z');
    expect(text).toContain('DTEND:20261221T010000Z');
    expect(text).toContain('DTSTAMP:20261214T150000Z');
    expect(text).toContain('LOCATION:Salón comunal');
    expect(text).toContain(
      'DESCRIPTION:Objeto: aprobar el presupuesto\\, revisar obras',
    );
    expect(text).toContain(
      'ORGANIZER;CN="Conjunto Los Pinos":mailto:admin@pinos.test',
    );
    expect(text).toContain(
      'ATTENDEE;ROLE=REQ-PARTICIPANT;CN="Marta Ríos":mailto:marta@pinos.test',
    );
    expect(text).toContain('STATUS:CONFIRMED');
  });

  it('la cancelación conserva el UID, sube la secuencia y marca el evento cancelado', () => {
    const text = unfold(
      buildCalendarInvite({
        ...base,
        method: 'CANCEL',
        sequence: 1,
        url: 'https://meet.example.com/abc',
      }),
    );
    expect(text).toContain('METHOD:CANCEL');
    expect(text).toContain('UID:sesion-123@zewa');
    expect(text).toContain('SEQUENCE:1');
    expect(text).toContain('STATUS:CANCELLED');
    expect(text).toContain('URL:https://meet.example.com/abc');
  });

  it('declara el método en el tipo MIME', () => {
    expect(calendarContentType('CANCEL')).toBe(
      'text/calendar; charset=utf-8; method=CANCEL',
    );
  });
});
