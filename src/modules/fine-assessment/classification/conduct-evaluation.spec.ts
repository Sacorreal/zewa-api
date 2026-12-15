import type { FineCaseFile } from '../case/fine-case-file';
import {
  citationFixture,
  pscRule,
  references,
} from '../rules/fine-rule.fixtures';
import {
  ConciliationRequirement,
  NO_CONCILIATION_CONDITIONS,
} from '../rules/fine-rule';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { evaluateConduct } from './conduct-evaluation';

const caseFile = (overrides: Partial<FineCaseFile> = {}): FineCaseFile => ({
  processId: 'p-actual',
  processCode: 'CRL-PSC-3101-2026-2',
  type: SanctionProcessType.Coexistence,
  occurredOn: '2026-03-01',
  assemblyId: null,
  propertyId: 'unidad',
  ownerIds: ['propietario'],
  respondentIds: ['propietario'],
  unitLocation: 'Torre 3 - Apartamento 101',
  monthlyFee: 350_000,
  fallbackRule: null,
  precedents: [],
  successiveAmounts: [],
  allegation: 'Ruido',
  statement: null,
  evidence: [],
  hasAffectedParty: false,
  breachedAgreementOf: null,
  ...overrides,
});

describe('evaluateConduct', () => {
  it('da la medida de la primera ocurrencia y no exige conciliación si la regla no la pide', () => {
    const { calculation, conciliation } = evaluateConduct(
      pscRule(),
      caseFile(),
      [],
      references(),
    );
    expect(calculation.kind).toBe('NON_PECUNIARY');
    expect(conciliation.required).toBe(false);
  });

  it('decide la conciliación con la regla y los hechos del expediente (CA-24)', () => {
    const rule = pscRule({
      conciliation: {
        requirement: ConciliationRequirement.Required,
        conditions: {
          ...NO_CONCILIATION_CONDITIONS,
          onlyWithAffectedParty: true,
        },
        citations: [citationFixture],
      },
    });
    expect(
      evaluateConduct(rule, caseFile(), [], references()).conciliation.required,
    ).toBe(false);
    const withParty = evaluateConduct(
      rule,
      caseFile({ hasAffectedParty: true }),
      [],
      references(),
    );
    expect(withParty.conciliation).toMatchObject({
      required: true,
      citations: [citationFixture],
    });
  });
});
