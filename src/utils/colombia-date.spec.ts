import { colombiaDateOf, todayInColombia } from './colombia-date';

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
});
