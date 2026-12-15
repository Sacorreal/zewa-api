import {
  ConciliationRequirement,
  FineBase,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
  MeasureExecution,
  NO_CONCILIATION_CONDITIONS,
  RecidivismScope,
  RecidivismSubject,
} from './fine-rule';
import { citationFixture, ipaRule, pscRule } from './fine-rule.fixtures';
import {
  conciliationRequiredRules,
  legalCapWarnings,
  validateRuleSet,
} from './fine-rule-set';

const warning = {
  fromOccurrence: 1,
  measure: {
    description: 'amonestación escrita',
    execution: MeasureExecution.Immediate,
  },
};

const required = (
  overrides: Partial<typeof NO_CONCILIATION_CONDITIONS> = {},
) => ({
  requirement: ConciliationRequirement.Required,
  conditions: { ...NO_CONCILIATION_CONDITIONS, ...overrides },
  citations: [citationFixture],
});

describe('validateRuleSet', () => {
  it('acepta una tabla bien formada', () => {
    expect(validateRuleSet([ipaRule()], 'TENANT')).toEqual([]);
  });

  it('rechaza claves repetidas y más de una regla IPA', () => {
    const errors = validateRuleSet([ipaRule(), ipaRule()], 'TENANT');
    expect(errors).toEqual(
      expect.arrayContaining([
        'Claves de regla repetidas: ipa.',
        'La tabla admite una sola regla IPA.',
      ]),
    );
  });

  it('una regla del agente sin cita no se confirma como tal', () => {
    expect(validateRuleSet([ipaRule({ citations: [] })], 'TENANT')).toEqual([
      expect.stringContaining('Asúmela como regla del administrador'),
    ]);
    expect(
      validateRuleSet(
        [ipaRule({ citations: [], origin: FineRuleOrigin.Administrator })],
        'TENANT',
      ),
    ).toEqual([]);
  });

  it('exige ventana de reincidencia, unidades coherentes y escala desde la primera vez', () => {
    const errors = validateRuleSet(
      [
        ipaRule({
          recidivism: null,
          steps: [
            { fromOccurrence: 2, value: 1, unit: FineUnit.Pesos },
            { fromOccurrence: 3, value: 2, unit: FineUnit.Installments },
          ],
        }),
      ],
      'TENANT',
    );
    expect(errors).toHaveLength(3);
  });

  it('la tabla de una asamblea solo admite la regla IPA', () => {
    expect(validateRuleSet([pscRule()], 'ASSEMBLY')).toEqual([
      expect.stringContaining('solo admite la regla de participación'),
    ]);
  });

  it('una conducta PSC necesita nombre y descripción', () => {
    expect(validateRuleSet([pscRule({ conduct: null })], 'TENANT')).toEqual([
      expect.stringContaining('nombra y describe la conducta'),
    ]);
  });
});

describe('validateRuleSet con base SMMLV', () => {
  const minimumWageRule = (overrides = {}) =>
    ipaRule({
      base: FineBase.MinimumWage,
      steps: [{ fromOccurrence: 1, value: 0.2, unit: FineUnit.MinimumWages }],
      recidivism: null,
      ...overrides,
    });

  it('acepta escalones y tope en salarios mínimos o tope en pesos', () => {
    expect(validateRuleSet([minimumWageRule()], 'TENANT')).toEqual([]);
    expect(
      validateRuleSet(
        [minimumWageRule({ cap: { value: 1, unit: FineUnit.MinimumWages } })],
        'TENANT',
      ),
    ).toEqual([]);
    expect(
      validateRuleSet(
        [minimumWageRule({ cap: { value: 500_000, unit: FineUnit.Pesos } })],
        'TENANT',
      ),
    ).toEqual([]);
  });

  it('rechaza unidades que no corresponden a la base', () => {
    expect(
      validateRuleSet(
        [
          minimumWageRule({
            steps: [
              { fromOccurrence: 1, value: 1, unit: FineUnit.Installments },
            ],
            cap: { value: 2, unit: FineUnit.Installments },
          }),
        ],
        'TENANT',
      ),
    ).toEqual([
      'Regla «ipa»: la unidad INSTALLMENTS no corresponde a la base MINIMUM_WAGE.',
      'Regla «ipa»: con base en SMMLV, el tope va en salarios mínimos o en pesos.',
    ]);
    expect(
      validateRuleSet(
        [ipaRule({ cap: { value: 1, unit: FineUnit.MinimumWages } })],
        'TENANT',
      ),
    ).toEqual([
      'Regla «ipa»: con base en la cuota, el tope va en cuotas, porcentaje de la cuota o pesos.',
    ]);
  });
});

describe('validateRuleSet con escalones no pecuniarios y conciliación', () => {
  it('acepta la conducta «amonestación → 100 % → 150 %» en una sola regla', () => {
    expect(validateRuleSet([pscRule()], 'TENANT')).toEqual([]);
  });

  it('acepta una regla PSC solo con medidas como no pecuniaria', () => {
    const rule = pscRule({
      sanctionKind: FineSanctionKind.NonPecuniary,
      base: null,
      steps: [warning],
      recidivism: null,
    });
    expect(validateRuleSet([rule], 'TENANT')).toEqual([]);
  });

  it('exige coherencia entre la clase de sanción y la escala', () => {
    expect(
      validateRuleSet(
        [pscRule({ steps: [warning], recidivism: null })],
        'TENANT',
      ),
    ).toEqual([expect.stringContaining('al menos un valor en dinero')]);
    expect(
      validateRuleSet(
        [pscRule({ sanctionKind: FineSanctionKind.NonPecuniary })],
        'TENANT',
      ),
    ).toEqual([expect.stringContaining('solo lleva medidas')]);
  });

  it('los escalones no pecuniarios y el sujeto «responsable» son solo de convivencia', () => {
    const errors = validateRuleSet(
      [
        ipaRule({
          steps: [
            warning,
            { fromOccurrence: 2, value: 1, unit: FineUnit.Installments },
          ],
          recidivism: {
            windowMonths: 12,
            subject: RecidivismSubject.Respondent,
            scope: RecidivismScope.SameProcessType,
          },
        }),
      ],
      'TENANT',
    );
    expect(errors).toEqual([
      expect.stringContaining('admiten escalones no pecuniarios'),
      expect.stringContaining('reincidencia del responsable'),
    ]);
  });

  it('exige describir la medida', () => {
    const rule = pscRule({
      steps: [
        { ...warning, measure: { ...warning.measure, description: '  ' } },
        { fromOccurrence: 2, value: 100, unit: FineUnit.Percent },
      ],
    });
    expect(validateRuleSet([rule], 'TENANT')).toEqual([
      expect.stringContaining('describe la medida'),
    ]);
  });

  it('la exigencia de conciliación es obligatoria en PSC y no existe en IPA', () => {
    expect(
      validateRuleSet([pscRule({ conciliation: null })], 'TENANT'),
    ).toEqual([expect.stringContaining('exige la conciliación previa')]);
    expect(
      validateRuleSet([ipaRule({ conciliation: required() })], 'TENANT'),
    ).toEqual([expect.stringContaining('no lleva exigencia de conciliación')]);
  });

  it('una exigencia del agente sin cita no se confirma; sin exigencia no hay condiciones', () => {
    expect(
      validateRuleSet(
        [pscRule({ conciliation: { ...required(), citations: [] } })],
        'TENANT',
      ),
    ).toEqual([expect.stringContaining('no tiene cita válida')]);
    expect(
      validateRuleSet(
        [
          pscRule({
            conciliation: {
              ...required(),
              citations: [],
            },
            origin: FineRuleOrigin.Administrator,
          }),
        ],
        'TENANT',
      ),
    ).toEqual([]);
    expect(
      validateRuleSet(
        [
          pscRule({
            conciliation: {
              requirement: ConciliationRequirement.NotRequired,
              conditions: { onlyWithAffectedParty: true, upToOccurrence: null },
              citations: [],
            },
          }),
        ],
        'TENANT',
      ),
    ).toEqual([expect.stringContaining('no lleva condiciones')]);
  });

  it('conciliationRequiredRules lista las conductas que exigen la conciliación', () => {
    const rules = [
      pscRule(),
      pscRule({ key: 'mascotas', conciliation: required() }),
      ipaRule(),
    ];
    expect(conciliationRequiredRules(rules).map(({ key }) => key)).toEqual([
      'mascotas',
    ]);
  });
});

describe('legalCapWarnings', () => {
  it('no evalúa los escalones no pecuniarios', () => {
    expect(legalCapWarnings([pscRule()])).toEqual([]);
    expect(
      legalCapWarnings([
        pscRule({
          base: FineBase.MonthlyFee,
          steps: [
            warning,
            { fromOccurrence: 2, value: 250, unit: FineUnit.Percent },
          ],
        }),
      ]),
    ).toHaveLength(1);
  });

  it('avisa cuando la escala o el tope superan dos cuotas', () => {
    expect(legalCapWarnings([ipaRule()])).toEqual([]);
    expect(
      legalCapWarnings([
        ipaRule({
          steps: [{ fromOccurrence: 1, value: 250, unit: FineUnit.Percent }],
          recidivism: null,
        }),
      ]),
    ).toHaveLength(1);
  });
});
