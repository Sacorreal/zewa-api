import {
  describeMeasurePeriod,
  measurePeriodError,
} from './measure-application';

describe('registro de la medida con duración', () => {
  const context = { judicialDeadline: '2027-03-01', today: '2027-03-05' };

  it('acepta un periodo posterior a la firmeza que aún no termina', () => {
    expect(
      measurePeriodError(
        { startsOn: '2027-03-02', endsOn: '2027-04-01' },
        context,
      ),
    ).toBeNull();
    expect(
      measurePeriodError(
        { startsOn: '2027-03-05', endsOn: '2027-03-05' },
        context,
      ),
    ).toBeNull();
  });

  it('no empieza antes de quedar en firme la sanción', () => {
    expect(
      measurePeriodError(
        { startsOn: '2027-03-01', endsOn: '2027-04-01' },
        context,
      ),
    ).toContain('1 de marzo de 2027');
  });

  it('no termina antes de empezar ni antes de hoy', () => {
    expect(
      measurePeriodError(
        { startsOn: '2027-03-10', endsOn: '2027-03-09' },
        context,
      ),
    ).toBe('La fecha de fin no puede ser anterior a la fecha de inicio.');
    expect(
      measurePeriodError(
        { startsOn: '2027-03-02', endsOn: '2027-03-04' },
        context,
      ),
    ).toBe('La fecha de fin no puede ser anterior a hoy.');
  });

  it('describe el periodo para el historial', () => {
    expect(
      describeMeasurePeriod({ startsOn: '2027-03-02', endsOn: '2027-04-01' }),
    ).toBe('Medida aplicada del 2 de marzo de 2027 al 1 de abril de 2027.');
  });
});
