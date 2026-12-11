import { defenseSummaryOf } from './defense-summary';

describe('defenseSummaryOf ([RESUMEN DESCARGOS])', () => {
  it('con descargos, cita el escrito del investigado', () => {
    expect(defenseSummaryOf('  No estaba en casa.  ', '2026-12-10')).toBe(
      'Que el investigado presentó los siguientes descargos: «No estaba en casa.».',
    );
  });

  it('sin descargos, deja constancia del vencimiento del término', () => {
    expect(defenseSummaryOf(null, '2026-12-10')).toBe(
      'Que vencido el término, el 10 de diciembre de 2026, el investigado no presentó descargos.',
    );
  });

  it('sin escrito ni fecha límite, la variable queda faltante', () => {
    expect(defenseSummaryOf('', null)).toBeNull();
  });
});
