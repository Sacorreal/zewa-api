import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { FineCaseFile } from '../case/fine-case-file';
import { FineModifierKind, FineUnit } from '../rules/fine-rule';
import { ipaRule, references } from '../rules/fine-rule.fixtures';
import {
  ClassificationOutcome,
  type VerifiedClassification,
} from './fine-classification-result';
import {
  type FineSuggestion,
  SuggestionKind,
  suggestAmounts,
} from './fine-suggestions';

const CATALOG = [
  ipaRule({
    key: 'ruido',
    processType: SanctionProcessType.Coexistence,
    conduct: { name: 'Ruido excesivo', description: 'Ruido.' },
    steps: [{ fromOccurrence: 1, value: 50, unit: FineUnit.Percent }],
    recidivism: null,
    modifiers: [
      {
        key: 'nocturno',
        label: 'Nocturno',
        kind: FineModifierKind.Aggravating,
        percent: 25,
        citations: [],
      },
    ],
  }),
  ipaRule({
    key: 'mascotas',
    processType: SanctionProcessType.Coexistence,
    conduct: { name: 'Mascotas sin correa', description: 'Mascotas.' },
    steps: [{ fromOccurrence: 1, value: 30, unit: FineUnit.Percent }],
    recidivism: null,
  }),
];

const caseFile = (monthlyFee: number | null = 300_000): FineCaseFile => ({
  processId: 'proceso-1',
  processCode: 'LP-PSC-3101-2027-1',
  type: SanctionProcessType.Coexistence,
  occurredOn: '2027-01-20',
  assemblyId: null,
  propertyId: 'unidad-1',
  ownerIds: ['propietario-1'],
  respondentIds: ['propietario-1'],
  unitLocation: 'Torre 3 - Apartamento 101',
  monthlyFee,
  fallbackRule: null,
  precedents: [],
  successiveAmounts: [],
  allegation: 'Música a alto volumen a la 1 a. m. con el perro suelto.',
  statement: null,
  evidence: [],
  hasAffectedParty: false,
  breachedAgreementOf: null,
});

const classification = (
  overrides: Partial<VerifiedClassification> = {},
): VerifiedClassification => ({
  outcome: ClassificationOutcome.Classified,
  conductKey: 'ruido',
  explanation: 'Ruido nocturno.',
  modifiers: [
    { key: 'nocturno', evidenceLabels: ['P1'], explanation: 'Hora del video.' },
  ],
  alternatives: [
    { conductKey: 'mascotas', difference: 'El perro estaba suelto.' },
  ],
  citations: [],
  issues: [],
  adjustments: [],
  ...overrides,
});

const amountOf = ({ calculation }: FineSuggestion) =>
  calculation.kind === 'ASSESSED' ? calculation.breakdown.amount : null;

describe('suggestAmounts', () => {
  it('sugiere el valor de la conducta propuesta y de cada alternativa', () => {
    const suggestions = suggestAmounts(
      classification(),
      CATALOG,
      caseFile(),
      references(),
    );

    expect(
      suggestions.map((suggestion) => [
        suggestion.kind,
        suggestion.conductName,
        suggestion.modifierKeys,
        amountOf(suggestion),
      ]),
    ).toEqual([
      [SuggestionKind.Proposed, 'Ruido excesivo', ['nocturno'], 187_500],
      [SuggestionKind.Alternative, 'Mascotas sin correa', [], 90_000],
    ]);
  });

  it('sin clasificación no hay valor sugerido', () => {
    expect(
      suggestAmounts(
        classification({ outcome: ClassificationOutcome.Inconclusive }),
        CATALOG,
        caseFile(),
        references(),
      ),
    ).toEqual([]);
  });

  it('explica qué falta en lugar de suponer un valor', () => {
    const [proposed] = suggestAmounts(
      classification(),
      CATALOG,
      caseFile(null),
      references(),
    );
    expect(proposed.calculation.kind).toBe('BLOCKED');
  });
});
