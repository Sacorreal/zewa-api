import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  calculateFine,
  type FineBreakdown,
  type FineCalculation,
  FineCapKind,
  type FinePrecedent,
  LEGACY_NON_PECUNIARY_RULE,
  MISSING_MONTHLY_FEE,
  missingMinimumWage,
  monthsBefore,
  occurrenceOf,
  roundAmount,
} from './fine-calculator';
import {
  FineBase,
  FineModifierKind,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
  MeasureExecution,
  RecidivismScope,
  RecidivismSubject,
  RoundingMode,
} from './fine-rule';
import {
  facts,
  ipaRule,
  precedent,
  pscRule,
  references,
} from './fine-rule.fixtures';

const assessed = (calculation: FineCalculation): FineBreakdown => {
  if (calculation.kind !== 'ASSESSED') {
    throw new Error(`Se esperaba una tasación: ${JSON.stringify(calculation)}`);
  }
  return calculation.breakdown;
};

const noiseRule = ipaRule({
  key: 'ruido-nocturno',
  processType: SanctionProcessType.Coexistence,
  conduct: { name: 'Ruido después de las 10 p. m.', description: 'Ruido.' },
  steps: [
    { fromOccurrence: 1, value: 50, unit: FineUnit.Percent },
    { fromOccurrence: 2, value: 100, unit: FineUnit.Percent },
    { fromOccurrence: 3, value: 200, unit: FineUnit.Percent },
  ],
  recidivism: {
    windowMonths: 12,
    subject: RecidivismSubject.Unit,
    scope: RecidivismScope.SameConduct,
  },
  modifiers: [
    {
      key: 'nocturno',
      label: 'En horario nocturno',
      kind: FineModifierKind.Aggravating,
      percent: 25,
      citations: [],
    },
    {
      key: 'primera-vez-con-disculpa',
      label: 'Ofreció disculpas',
      kind: FineModifierKind.Mitigating,
      percent: 10,
      citations: [],
    },
  ],
});

const pscFacts = facts({
  processType: SanctionProcessType.Coexistence,
  conductKey: 'ruido-nocturno',
  monthlyFee: 300_000,
});

const noisePrecedent = (occurredOn: string) =>
  precedent({
    processId: `p-${occurredOn}`,
    type: SanctionProcessType.Coexistence,
    conductKey: 'ruido-nocturno',
    occurredOn,
  });

describe('calculateFine', () => {
  it('tasa la primera ocurrencia con la cuota de la unidad', () => {
    const breakdown = assessed(calculateFine(ipaRule(), facts(), references()));
    expect(breakdown).toMatchObject({
      occurrence: 1,
      amount: 350_000,
      appliedCap: null,
      equivalence: 'una (1) cuota de la expensa común',
      basis: 'Manual de convivencia, art. 32, num. 4',
    });
  });

  it('cuenta como reincidencia un antecedente en firme dentro de la ventana', () => {
    const breakdown = assessed(
      calculateFine(
        ipaRule(),
        facts({ precedents: [precedent()] }),
        references(),
      ),
    );
    expect(breakdown.occurrence).toBe(2);
    expect(breakdown.amount).toBe(700_000);
    expect(breakdown.precedents).toEqual([
      {
        processId: 'p-anterior',
        code: 'CRL-IPA-T3101-2026-4',
        occurredOn: '2026-03-15',
      },
    ]);
    expect(breakdown.equivalence).toBe(
      'dos (2) cuotas de la expensa común por reincidencia (2.ª ocurrencia)',
    );
  });

  it('ignora antecedentes fuera de la ventana, de otra unidad o de otro tipo', () => {
    const breakdown = assessed(
      calculateFine(
        ipaRule(),
        facts({
          precedents: [
            precedent({ occurredOn: '2024-12-31' }),
            precedent({ propertyId: 'unidad-2', ownerIds: ['otro'] }),
            precedent({ type: SanctionProcessType.Coexistence }),
          ],
        }),
        references(),
      ),
    );
    expect(breakdown.occurrence).toBe(1);
  });

  it('con sujeto «propietario» cuenta antecedentes del mismo dueño en otra unidad', () => {
    const rule = ipaRule({
      recidivism: {
        windowMonths: 24,
        subject: RecidivismSubject.Owner,
        scope: RecidivismScope.SameProcessType,
      },
    });
    const breakdown = assessed(
      calculateFine(
        rule,
        facts({ precedents: [precedent({ propertyId: 'unidad-9' })] }),
        references(),
      ),
    );
    expect(breakdown.occurrence).toBe(2);
  });

  it('con alcance «misma conducta» no cuenta otras conductas de convivencia', () => {
    const breakdown = assessed(
      calculateFine(
        noiseRule,
        {
          ...pscFacts,
          precedents: [
            { ...noisePrecedent('2026-12-01'), conductKey: 'mascotas' },
          ],
        },
        references(),
      ),
    );
    expect(breakdown.occurrence).toBe(1);
    expect(breakdown.amount).toBe(150_000);
  });

  it('aplica agravantes y atenuantes confirmados sobre el valor del escalón', () => {
    const breakdown = assessed(
      calculateFine(
        noiseRule,
        {
          ...pscFacts,
          modifierKeys: ['nocturno', 'primera-vez-con-disculpa'],
        },
        references(),
      ),
    );
    expect(breakdown.modifiersPercent).toBe(15);
    expect(breakdown.amount).toBe(172_500);
    expect(breakdown.equivalence).toContain('(+15 %)');
  });

  it('limita al tope legal de dos cuotas aunque la regla indique más (ejemplo PSC del requerimiento)', () => {
    const breakdown = assessed(
      calculateFine(
        noiseRule,
        {
          ...pscFacts,
          precedents: [
            noisePrecedent('2026-06-01'),
            noisePrecedent('2026-10-01'),
          ],
          modifierKeys: ['nocturno'],
        },
        references(),
      ),
    );
    expect(breakdown.occurrence).toBe(3);
    expect(breakdown.roundedAmount).toBe(750_000);
    expect(breakdown.appliedCap).toBe(FineCapKind.LegalPerFine);
    expect(breakdown.amount).toBe(600_000);
    expect(breakdown.basis).toContain(
      'valor limitado por la Ley 675 de 2001, art. 59',
    );
  });

  it('aplica el tope del reglamento cuando es menor', () => {
    const rule = ipaRule({ cap: { value: 150, unit: FineUnit.Percent } });
    const breakdown = assessed(
      calculateFine(rule, facts({ precedents: [precedent()] }), references()),
    );
    expect(breakdown.appliedCap).toBe(FineCapKind.Regulation);
    expect(breakdown.amount).toBe(525_000);
  });

  it('nunca supera el saldo del tope de diez cuotas de multas sucesivas', () => {
    const breakdown = assessed(
      calculateFine(
        ipaRule(),
        facts({
          successiveAmounts: [700_000, 700_000, 700_000, 700_000, 700_000],
        }),
        references(),
      ),
    );
    expect(breakdown.appliedCap).toBe(FineCapKind.LegalSuccessive);
    expect(breakdown.amount).toBe(0);
  });

  it('verifica el tope legal también con base en valor fijo', () => {
    const rule = ipaRule({
      base: FineBase.FixedAmount,
      steps: [{ fromOccurrence: 1, value: 900_000, unit: FineUnit.Pesos }],
      recidivism: null,
    });
    const breakdown = assessed(calculateFine(rule, facts(), references()));
    expect(breakdown.amount).toBe(700_000);
    expect(breakdown.appliedCap).toBe(FineCapKind.LegalPerFine);
  });

  it('redondea según la regla', () => {
    const rule = ipaRule({
      steps: [{ fromOccurrence: 1, value: 33, unit: FineUnit.Percent }],
      recidivism: null,
      rounding: { mode: RoundingMode.Up, multiple: 1000 },
    });
    const breakdown = assessed(
      calculateFine(rule, facts({ monthlyFee: 345_678 }), references()),
    );
    expect(breakdown.adjustedAmount).toBeCloseTo(114_073.74);
    expect(breakdown.amount).toBe(115_000);
  });

  it('no tasa sin la cuota de la unidad', () => {
    expect(
      calculateFine(ipaRule(), facts({ monthlyFee: null }), references()),
    ).toEqual({
      kind: 'BLOCKED',
      missing: [MISSING_MONTHLY_FEE],
    });
  });

  it('no tasa una escala por reincidencia sin ventana', () => {
    expect(
      calculateFine(ipaRule({ recidivism: null }), facts(), references()).kind,
    ).toBe('BLOCKED');
  });

  it('no tasa con agravantes que la regla no tiene', () => {
    expect(
      calculateFine(
        noiseRule,
        { ...pscFacts, modifierKeys: ['inventado'] },
        references(),
      ).kind,
    ).toBe('BLOCKED');
  });

  it('una regla no pecuniaria con el formato anterior (sin escalones) no se tasa', () => {
    const rule = ipaRule({
      processType: SanctionProcessType.Coexistence,
      sanctionKind: FineSanctionKind.NonPecuniary,
      base: null,
      steps: [],
      recidivism: null,
      origin: FineRuleOrigin.Administrator,
    });
    expect(calculateFine(rule, facts(), references())).toEqual({
      kind: 'BLOCKED',
      missing: [LEGACY_NON_PECUNIARY_RULE('ipa')],
    });
  });
});

describe('calculateFine con escalones no pecuniarios (PSC)', () => {
  const coexistence = (overrides: Partial<FinePrecedent> = {}) =>
    precedent({
      type: SanctionProcessType.Coexistence,
      conductKey: 'ruido',
      occurredOn: '2026-10-01',
      ...overrides,
    });
  const pscFacts = (overrides: Parameters<typeof facts>[0] = {}) =>
    facts({
      processType: SanctionProcessType.Coexistence,
      conductKey: 'ruido',
      ...overrides,
    });

  it('la primera ocurrencia es una amonestación, sin valor en pesos', () => {
    expect(calculateFine(pscRule(), pscFacts(), references())).toMatchObject({
      kind: 'NON_PECUNIARY',
      ruleKey: 'ruido',
      measure: {
        description: 'amonestación escrita',
        execution: MeasureExecution.Immediate,
      },
      occurrence: 1,
      precedents: [],
    });
  });

  it('la medida no exige la cuota de la unidad', () => {
    expect(
      calculateFine(pscRule(), pscFacts({ monthlyFee: null }), references())
        .kind,
    ).toBe('NON_PECUNIARY');
  });

  it('con una amonestación en firme, la siguiente ocurrencia es pecuniaria (100 %)', () => {
    const result = calculateFine(
      pscRule(),
      pscFacts({ precedents: [coexistence()] }),
      references(),
    );
    expect(result).toMatchObject({
      kind: 'ASSESSED',
      breakdown: { occurrence: 2, amount: 350_000 },
    });
  });

  it('la tercera ocurrencia aplica el 150 % de la cuota', () => {
    const result = calculateFine(
      pscRule(),
      pscFacts({
        precedents: [
          coexistence({ processId: 'a' }),
          coexistence({ processId: 'b', occurredOn: '2026-12-01' }),
        ],
        monthlyFee: 300_000,
      }),
      references(),
    );
    expect(result).toMatchObject({
      kind: 'ASSESSED',
      breakdown: { occurrence: 3, stepAmount: 450_000, amount: 450_000 },
    });
  });

  it('con sujeto «responsable» cuenta los antecedentes de la misma persona en otra unidad', () => {
    const rule = pscRule({
      recidivism: {
        windowMonths: 12,
        subject: RecidivismSubject.Respondent,
        scope: RecidivismScope.SameConduct,
      },
    });
    const otherUnit = coexistence({
      propertyId: 'unidad-2',
      ownerIds: ['otro-propietario'],
      respondentIds: ['arrendatario-1'],
    });
    const previousOwner = coexistence({
      processId: 'del-propietario',
      respondentIds: ['propietario-1'],
    });
    const result = calculateFine(
      rule,
      pscFacts({
        respondentIds: ['arrendatario-1'],
        precedents: [otherUnit, previousOwner],
      }),
      references(),
    );
    expect(result).toMatchObject({
      kind: 'ASSESSED',
      breakdown: {
        occurrence: 2,
        precedents: [{ processId: otherUnit.processId }],
      },
    });
  });
});

describe('occurrenceOf', () => {
  it('cuenta los antecedentes en firme con la reincidencia de la regla', () => {
    expect(
      occurrenceOf(ipaRule(), facts({ precedents: [precedent()] })),
    ).toEqual({
      occurrence: 2,
      precedents: [
        {
          processId: 'p-anterior',
          code: 'CRL-IPA-T3101-2026-4',
          occurredOn: '2026-03-15',
        },
      ],
    });
  });
});

describe('calculateFine con base SMMLV', () => {
  const MINIMUM_WAGE = 1_750_905;
  const minimumWageRule = (value: number) =>
    ipaRule({
      base: FineBase.MinimumWage,
      steps: [{ fromOccurrence: 1, value, unit: FineUnit.MinimumWages }],
      recidivism: null,
    });

  it('tasa con el SMMLV del año de la imposición y lo guarda en el desglose', () => {
    const breakdown = assessed(
      calculateFine(
        minimumWageRule(0.1),
        facts(),
        references({ year: 2027, minimumWage: MINIMUM_WAGE }),
      ),
    );
    expect(breakdown).toMatchObject({
      base: FineBase.MinimumWage,
      minimumWage: { year: 2027, amount: MINIMUM_WAGE },
      amount: 175_091,
      appliedCap: null,
      equivalence: '0,1 salarios mínimos mensuales legales vigentes (SMMLV)',
    });
  });

  it('sigue limitando la multa a dos cuotas de la unidad (Ley 675, art. 59)', () => {
    const breakdown = assessed(
      calculateFine(
        minimumWageRule(1),
        facts({ monthlyFee: 350_000 }),
        references({ minimumWage: MINIMUM_WAGE }),
      ),
    );
    expect(breakdown.amount).toBe(700_000);
    expect(breakdown.appliedCap).toBe(FineCapKind.LegalPerFine);
  });

  it('convierte el tope reglamentario en salarios mínimos', () => {
    const rule = {
      ...minimumWageRule(0.3),
      cap: { value: 0.2, unit: FineUnit.MinimumWages },
    };
    const breakdown = assessed(
      calculateFine(
        rule,
        facts({ monthlyFee: 2_000_000 }),
        references({ minimumWage: 1_000_000 }),
      ),
    );
    expect(breakdown.amount).toBe(200_000);
    expect(breakdown.appliedCap).toBe(FineCapKind.Regulation);
  });

  it('no tasa sin el SMMLV del año ni lo supone', () => {
    expect(
      calculateFine(minimumWageRule(1), facts(), references({ year: 2028 })),
    ).toEqual({ kind: 'BLOCKED', missing: [missingMinimumWage(2028)] });
    expect(
      calculateFine(
        minimumWageRule(1),
        facts({ monthlyFee: null }),
        references(),
      ),
    ).toEqual({
      kind: 'BLOCKED',
      missing: [MISSING_MONTHLY_FEE, missingMinimumWage(2027)],
    });
  });

  it('una regla sobre la cuota no necesita el SMMLV', () => {
    const breakdown = assessed(calculateFine(ipaRule(), facts(), references()));
    expect(breakdown.minimumWage).toBeNull();
  });
});

describe('monthsBefore y roundAmount', () => {
  it('resta meses calendario ajustando el fin de mes', () => {
    expect(monthsBefore('2027-03-31', 1)).toBe('2027-02-28');
    expect(monthsBefore('2027-01-20', 24)).toBe('2025-01-20');
  });

  it('redondea sin errores de coma flotante', () => {
    expect(
      roundAmount(0.1 + 0.2, { mode: RoundingMode.Nearest, multiple: 1 }),
    ).toBe(0);
    expect(
      roundAmount(699_999.995, { mode: RoundingMode.Nearest, multiple: 1 }),
    ).toBe(700_000);
    expect(
      roundAmount(114_001, { mode: RoundingMode.Down, multiple: 1000 }),
    ).toBe(114_000);
  });
});
