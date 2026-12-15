import {
  calculateFine,
  MISSING_MONTHLY_FEE,
} from '../fine-assessment/rules/fine-calculator';
import { FineUnit, MeasureExecution } from '../fine-assessment/rules/fine-rule';
import {
  facts,
  pscRule,
  references,
} from '../fine-assessment/rules/fine-rule.fixtures';
import { SanctionRecipientRole } from '../sanction-cases/entities/sanction-notification.entity';
import {
  NO_REACHABLE_RESPONDENTS,
  NO_RESPONDENTS,
  summonsBlockers,
} from './psc-summons-readiness';
import { calculationFacts } from './psc-summons.views';

const lessee = { membershipId: 'm-1', name: 'Luis Mora', email: null };
const reachable = {
  principals: [
    {
      role: SanctionRecipientRole.Lessee,
      name: 'Luis Mora',
      email: 'luis@pinos.test',
    },
  ],
};
/** Multa desde la primera ocurrencia (100 % de la cuota). */
const assessed = calculateFine(
  pscRule({
    steps: [{ fromOccurrence: 1, value: 100, unit: FineUnit.Percent }],
  }),
  facts({ conductKey: 'ruido' }),
  references(),
);

describe('summonsBlockers (paso 5.4)', () => {
  it('sin bloqueos si la tasación se calcula y un responsable tiene correo', () => {
    expect(
      summonsBlockers({
        calculation: assessed,
        respondents: [lessee],
        audience: reachable,
      }),
    ).toEqual([]);
  });

  it('explica la falta de cuota y de responsables a la vez', () => {
    expect(
      summonsBlockers({
        calculation: { kind: 'BLOCKED', missing: [MISSING_MONTHLY_FEE] },
        respondents: [],
        audience: { principals: [] },
      }),
    ).toEqual([MISSING_MONTHLY_FEE, NO_RESPONDENTS]);
  });

  it('bloquea si ningún responsable tiene forma de notificación', () => {
    expect(
      summonsBlockers({
        calculation: assessed,
        respondents: [lessee],
        audience: { principals: [] },
      }),
    ).toEqual([NO_REACHABLE_RESPONDENTS]);
  });
});

describe('calculationFacts', () => {
  it('la multa aporta el valor, la equivalencia y su fundamento', () => {
    expect(assessed.kind).toBe('ASSESSED');
    const { outcome, basis } = calculationFacts(assessed);
    expect(outcome).toEqual(expect.objectContaining({ kind: 'PECUNIARY' }));
    expect(basis).toEqual(expect.any(String));
  });

  it('la medida no pecuniaria aporta la medida, sin valor', () => {
    // `pscRule()`: amonestación escrita en la primera ocurrencia.
    const measure = calculateFine(
      pscRule(),
      facts({ conductKey: 'ruido' }),
      references(),
    );
    expect(measure.kind).toBe('NON_PECUNIARY');
    expect(calculationFacts(measure).outcome).toEqual({
      kind: 'NON_PECUNIARY',
      measure: {
        description: 'amonestación escrita',
        execution: MeasureExecution.Immediate,
      },
    });
  });

  it('sin cálculo no hay sanción que describir', () => {
    expect(
      calculationFacts({ kind: 'BLOCKED', missing: ['falta la cuota'] }),
    ).toEqual({ outcome: null, basis: null, precedents: [] });
  });
});
