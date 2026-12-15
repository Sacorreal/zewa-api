import {
  colombiaDateOf,
  colombiaYearOf,
  formatColombiaDateTime,
  todayInColombia,
} from './colombia-date';

describe('colombia-date', () => {
  it('usa la fecha de Colombia aunque en UTC ya sea el día siguiente', () => {
    const lateNightInBogota = new Date('2026-03-01T03:30:00Z');
    expect(todayInColombia(lateNightInBogota)).toBe('2026-02-28');
    expect(colombiaDateOf(lateNightInBogota)).toBe('2026-02-28');
  });

  it('formatea con ceros a la izquierda', () => {
    expect(todayInColombia(new Date('2026-01-05T15:00:00Z'))).toBe(
      '2026-01-05',
    );
  });

  it('toma el año de Colombia en el cambio de año', () => {
    expect(colombiaYearOf(new Date('2027-01-01T03:00:00Z'))).toBe(2026);
    expect(colombiaYearOf(new Date('2027-01-01T05:00:00Z'))).toBe(2027);
  });

  it('formatea fecha y hora legibles en hora de Colombia', () => {
    const text = formatColombiaDateTime(new Date('2027-01-01T03:30:00Z'));
    expect(text).toContain('31 de diciembre de 2026');
    expect(text).toMatch(/10:30/);
  });
});
