import { DocumentOmission } from '../../../shared/ai';
import {
  CriterionVerdict,
  type DefenseConcept,
  DefenseOutcome,
  EVIDENCE_CRITERIA,
} from './defense-concept';
import { type DefenseSource, DefenseSourceRole } from './defense-sources';

/** Datos de prueba compartidos por las pruebas del agente. */
export const meetsAll = (note = 'Cumple.') =>
  Object.fromEntries(
    EVIDENCE_CRITERIA.map((key) => [
      key,
      { verdict: CriterionVerdict.Meets, note },
    ]),
  ) as DefenseConcept['evidenceAssessments'][number]['criteria'];

export const conceptFixture = (
  overrides: Partial<DefenseConcept> = {},
): DefenseConcept => ({
  outcome: DefenseOutcome.NotRecommendSanction,
  analysis: 'La incapacidad cubre la fecha de la asamblea.',
  comment: 'Concepto: NO procede recomendar la sanción. ...',
  evidenceAssessments: [{ evidenceLabel: 'P1', criteria: meetsAll() }],
  citations: [
    {
      documentLabel: 'D1',
      article: 'Artículo 12',
      numeral: null,
      page: '4',
      excerpt: 'Se excusa la inasistencia por fuerza mayor.',
    },
  ],
  issues: [],
  ...overrides,
});

export const sourceFixture = (
  label: string,
  role: DefenseSourceRole,
  omission: DocumentOmission | null = null,
): DefenseSource => ({
  label,
  role,
  documentId: `id-${label}`,
  name: `Documento ${label}`,
  fileName: `${label}.pdf`,
  omission,
});

export const SOURCES: DefenseSource[] = [
  sourceFixture('D1', DefenseSourceRole.Tenant),
  sourceFixture('D2', DefenseSourceRole.Assembly),
  sourceFixture('P1', DefenseSourceRole.Evidence),
];
