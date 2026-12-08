import {
  addBusinessDays,
  addCalendarMonthsToBusinessDay,
  businessDaysUntil,
  isBusinessDay,
  nextBusinessDayOnOrAfter,
  subtractBusinessDays,
} from './business-days';
import { addCalendarMonths } from './calendar-date';
import { colombianHolidays, easterSunday } from './colombian-holidays';

/** Festivos oficiales publicados (calendario laboral de Colombia). */
const OFFICIAL_HOLIDAYS: Record<number, string[]> = {
  2024: [
    '2024-01-01',
    '2024-01-08',
    '2024-03-25',
    '2024-03-28',
    '2024-03-29',
    '2024-05-01',
    '2024-05-13',
    '2024-06-03',
    '2024-06-10',
    '2024-07-01',
    '2024-07-20',
    '2024-08-07',
    '2024-08-19',
    '2024-10-14',
    '2024-11-04',
    '2024-11-11',
    '2024-12-08',
    '2024-12-25',
  ],
  // San Pedro y San Pablo y Sagrado Corazón coinciden el 30 de junio.
  2025: [
    '2025-01-01',
    '2025-01-06',
    '2025-03-24',
    '2025-04-17',
    '2025-04-18',
    '2025-05-01',
    '2025-06-02',
    '2025-06-23',
    '2025-06-30',
    '2025-07-20',
    '2025-08-07',
    '2025-08-18',
    '2025-10-13',
    '2025-11-03',
    '2025-11-17',
    '2025-12-08',
    '2025-12-25',
  ],
  2026: [
    '2026-01-01',
    '2026-01-12',
    '2026-03-23',
    '2026-04-02',
    '2026-04-03',
    '2026-05-01',
    '2026-05-18',
    '2026-06-08',
    '2026-06-15',
    '2026-06-29',
    '2026-07-20',
    '2026-08-07',
    '2026-08-17',
    '2026-10-12',
    '2026-11-02',
    '2026-11-16',
    '2026-12-08',
    '2026-12-25',
  ],
  2027: [
    '2027-01-01',
    '2027-01-11',
    '2027-03-22',
    '2027-03-25',
    '2027-03-26',
    '2027-05-01',
    '2027-05-10',
    '2027-05-31',
    '2027-06-07',
    '2027-07-05',
    '2027-07-20',
    '2027-08-07',
    '2027-08-16',
    '2027-10-18',
    '2027-11-01',
    '2027-11-15',
    '2027-12-08',
    '2027-12-25',
  ],
};

describe('colombianHolidays', () => {
  it.each(Object.entries(OFFICIAL_HOLIDAYS))(
    'coincide con los festivos oficiales de %s',
    (year, expected) => {
      expect([...colombianHolidays(Number(year))].sort()).toEqual(
        [...expected].sort(),
      );
    },
  );

  it('calcula el domingo de Pascua', () => {
    expect(easterSunday(2024)).toBe('2024-03-31');
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
  });
});

describe('días hábiles', () => {
  it('excluye fines de semana y festivos', () => {
    expect(isBusinessDay('2026-12-07')).toBe(true);
    expect(isBusinessDay('2026-12-08')).toBe(false);
    expect(isBusinessDay('2026-12-12')).toBe(false);
  });

  it('cuenta el término desde el día hábil siguiente', () => {
    // Viernes 6 de marzo de 2026 + 15 hábiles, con el festivo del 23 de marzo.
    expect(addBusinessDays('2026-03-06', 15)).toBe('2026-03-30');
    // Notificado un sábado: el primer día del término es el lunes.
    expect(addBusinessDays('2026-12-05', 1)).toBe('2026-12-07');
  });

  it('salta la Semana Santa', () => {
    expect(addBusinessDays('2026-04-01', 1)).toBe('2026-04-06');
  });

  it('del 6 de marzo al 6 de abril de 2026 hay 18 días hábiles', () => {
    expect(businessDaysUntil('2026-03-06', '2026-04-06')).toBe(18);
    expect(businessDaysUntil('2026-04-06', '2026-04-06')).toBe(0);
    expect(businessDaysUntil('2026-04-07', '2026-04-06')).toBe(0);
  });

  it('cuenta hacia atrás', () => {
    expect(subtractBusinessDays('2026-04-06', 1)).toBe('2026-04-01');
    expect(subtractBusinessDays('2026-04-06', 2)).toBe('2026-03-31');
  });

  it('pasa al siguiente hábil si la fecha no lo es', () => {
    expect(nextBusinessDayOnOrAfter('2026-12-07')).toBe('2026-12-07');
    expect(nextBusinessDayOnOrAfter('2026-12-24')).toBe('2026-12-24');
    expect(nextBusinessDayOnOrAfter('2026-12-25')).toBe('2026-12-28');
  });
});

describe('meses calendario', () => {
  it('cuenta de fecha a fecha', () => {
    expect(addCalendarMonths('2026-05-10', 1)).toBe('2026-06-10');
    expect(addCalendarMonths('2026-12-15', 1)).toBe('2027-01-15');
  });

  it('ajusta al último día del mes cuando el día no existe', () => {
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('si vence en día no hábil pasa al siguiente hábil', () => {
    // 10 de mayo de 2026 + 1 mes = miércoles 10 de junio.
    expect(addCalendarMonthsToBusinessDay('2026-05-10', 1)).toBe('2026-06-10');
    // 7 de nov. + 1 mes = lunes 7 de dic.; 8 de nov. + 1 mes = festivo → 9 de dic.
    expect(addCalendarMonthsToBusinessDay('2026-11-08', 1)).toBe('2026-12-09');
    // 13 de jun. + 1 mes = lunes 13 de jul.; 20 de jun. + 1 mes = festivo → 21 de jul.
    expect(addCalendarMonthsToBusinessDay('2026-06-20', 1)).toBe('2026-07-21');
  });
});
