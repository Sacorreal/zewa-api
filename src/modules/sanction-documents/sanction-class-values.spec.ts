import { MeasureExecution } from '../fine-assessment/rules/fine-rule';
import { sanctionClassValues } from './sanction-class-values';

describe('sanctionClassValues', () => {
  const fine = {
    kind: 'PECUNIARY' as const,
    amount: 350_000,
    equivalence: 'una (1) cuota de la expensa común',
  };

  it('describe la multa en pesos y en letras con su fecha de cargue', () => {
    const values = sanctionClassValues(fine, '2027-02-15');
    expect(values.sanctionAmountInWords).toBe(
      'trescientos cincuenta mil pesos m/cte.',
    );
    expect(values.sanctionDescription).toBe(
      'multa pecuniaria por valor de $ 350.000 (trescientos cincuenta mil pesos m/cte.), suma equivalente a una (1) cuota de la expensa común',
    );
    expect(values.enforcementOrder).toContain(
      'a partir del 15 de febrero de 2027',
    );
    expect(values.enforcementNotice).toContain(
      'a partir del 15 de febrero de 2027',
    );
    expect(values.nonPecuniaryMeasure).toBeNull();
  });

  it('deja faltantes las variables de ejecución de una multa sin fecha de cargue', () => {
    const values = sanctionClassValues(fine, null);
    expect(values.sanctionDescription).toBeTruthy();
    expect(values.enforcementOrder).toBeNull();
    expect(values.enforcementNotice).toBeNull();
  });

  it('describe una medida con duración', () => {
    const values = sanctionClassValues(
      {
        kind: 'NON_PECUNIARY',
        measure: {
          description: 'restricción del uso del salón comunal por un mes',
          execution: MeasureExecution.WithDuration,
        },
      },
      null,
    );
    expect(values.nonPecuniaryMeasure).toBe(
      'restricción del uso del salón comunal por un mes',
    );
    expect(values.sanctionDescription).toBe(values.nonPecuniaryMeasure);
    expect(values.enforcementOrder).toContain('fechas de inicio y de fin');
    expect(values.enforcementNotice).toContain('le comunicará');
    expect(values.sanctionAmountInWords).toBeNull();
  });

  it('describe una medida de ejecución inmediata', () => {
    const values = sanctionClassValues(
      {
        kind: 'NON_PECUNIARY',
        measure: {
          description: 'amonestación escrita',
          execution: MeasureExecution.Immediate,
        },
      },
      null,
    );
    expect(values.enforcementOrder).toContain(
      'Consignar la medida en el historial de la unidad privada',
    );
    expect(values.enforcementNotice).toContain('antecedente');
  });

  it('sin sanción fijada no resuelve nada', () => {
    expect(sanctionClassValues(null, null)).toEqual({});
  });
});
