import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  type ConciliationFacts,
  requiresConciliation,
} from './fine-conciliation';
import {
  ConciliationRequirement,
  type FineConciliation,
  NO_CONCILIATION_CONDITIONS,
} from './fine-rule';
import {
  citationFixture,
  facts,
  precedent,
  pscRule,
} from './fine-rule.fixtures';

const required = (
  conditions: Partial<FineConciliation['conditions']> = {},
): FineConciliation => ({
  requirement: ConciliationRequirement.Required,
  conditions: { ...NO_CONCILIATION_CONDITIONS, ...conditions },
  citations: [citationFixture],
});

const caseFacts = (
  overrides: Partial<ConciliationFacts> = {},
): ConciliationFacts => ({
  ...facts({
    processType: SanctionProcessType.Coexistence,
    conductKey: 'ruido',
  }),
  hasAffectedParty: false,
  breachedAgreementOf: null,
  ...overrides,
});

const firmNoise = precedent({
  type: SanctionProcessType.Coexistence,
  conductKey: 'ruido',
  occurredOn: '2026-10-01',
});

describe('requiresConciliation', () => {
  it('la exige con las citas de la regla cuando no tiene condiciones', () => {
    const decision = requiresConciliation(
      pscRule({ conciliation: required() }),
      caseFacts(),
    );
    expect(decision.required).toBe(true);
    expect(decision.reason).toContain('exige la conciliación previa');
    expect(decision.citations).toEqual([citationFixture]);
  });

  it('no la exige sin regla, con NOT_REQUIRED ni en reglas sin el campo', () => {
    expect(requiresConciliation(null, caseFacts()).required).toBe(false);
    const decision = requiresConciliation(pscRule(), caseFacts());
    expect(decision.required).toBe(false);
    expect(decision.reason).toContain('no exige');
    expect(decision.citations).toEqual([]);
    const legacy = pscRule();
    delete legacy.conciliation;
    expect(requiresConciliation(legacy, caseFacts()).required).toBe(false);
  });

  it('con «solo con parte afectada» depende de que el expediente la registre', () => {
    const rule = pscRule({
      conciliation: required({ onlyWithAffectedParty: true }),
    });
    expect(requiresConciliation(rule, caseFacts()).required).toBe(false);
    expect(
      requiresConciliation(rule, caseFacts({ hasAffectedParty: true }))
        .required,
    ).toBe(true);
  });

  it('con «hasta la ocurrencia» cuenta la reincidencia en firme de la tasación', () => {
    const rule = pscRule({ conciliation: required({ upToOccurrence: 1 }) });
    expect(requiresConciliation(rule, caseFacts()).required).toBe(true);
    const second = requiresConciliation(
      rule,
      caseFacts({ precedents: [firmNoise] }),
    );
    expect(second.required).toBe(false);
    expect(second.reason).toContain('esta es la 2.ª');
  });

  it('un expediente por incumplir un acuerdo conciliado nunca vuelve a conciliación', () => {
    const decision = requiresConciliation(
      pscRule({ conciliation: required() }),
      caseFacts({ breachedAgreementOf: 'expediente-conciliado' }),
    );
    expect(decision.required).toBe(false);
    expect(decision.reason).toContain('acuerdo conciliado');
  });
});
