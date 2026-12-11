import { MeasureExecution } from '../../fine-assessment/rules/fine-rule';
import { sanctionOutcomeOf } from './case-template-values';

const measure = {
  description: 'amonestación escrita',
  execution: MeasureExecution.Immediate,
};

describe('sanctionOutcomeOf', () => {
  it('la multa fijada se describe con su valor y su equivalencia', () => {
    expect(
      sanctionOutcomeOf({
        amount: 300_000,
        equivalence: 'una (1) cuota',
        measure: null,
      }),
    ).toEqual({
      kind: 'PECUNIARY',
      amount: 300_000,
      equivalence: 'una (1) cuota',
    });
  });

  it('la medida no pecuniaria fijada se describe sin valor en pesos', () => {
    expect(
      sanctionOutcomeOf({ amount: null, equivalence: null, measure }),
    ).toEqual({ kind: 'NON_PECUNIARY', measure });
  });

  it('sin tasación no hay sanción', () => {
    expect(sanctionOutcomeOf(null)).toBeNull();
  });
});
