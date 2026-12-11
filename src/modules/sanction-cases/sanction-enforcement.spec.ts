import { MeasureExecution } from '../fine-assessment/rules/fine-rule';
import { enforcementOf, SanctionEnforcement } from './sanction-enforcement';

describe('ejecución de la sanción en firme', () => {
  it('sin tasación o con multa, se carga en contabilidad', () => {
    expect(enforcementOf(null)).toBe(SanctionEnforcement.AccountingCharge);
    expect(enforcementOf({ measure: null })).toBe(
      SanctionEnforcement.AccountingCharge,
    );
  });

  it('la medida sigue su forma de ejecución', () => {
    expect(
      enforcementOf({
        measure: {
          description: 'restricción del uso del salón comunal',
          execution: MeasureExecution.WithDuration,
        },
      }),
    ).toBe(SanctionEnforcement.MeasureWithDuration);
    expect(
      enforcementOf({
        measure: {
          description: 'amonestación escrita',
          execution: MeasureExecution.Immediate,
        },
      }),
    ).toBe(SanctionEnforcement.MeasureImmediate);
  });
});
