import type { LlmOutputSchema } from '../../../shared/ai';

/** Resultado del concepto: el agente recomienda, nunca decide. */
export enum DefenseOutcome {
  RecommendSanction = 'RECOMMEND_SANCTION',
  NotRecommendSanction = 'NOT_RECOMMEND_SANCTION',
  /** Faltantes, contradicciones, pruebas ilegibles o normas ambiguas. */
  Inconclusive = 'INCONCLUSIVE',
}

export enum CriterionVerdict {
  Meets = 'MEETS',
  Fails = 'FAILS',
  Undetermined = 'UNDETERMINED',
}

/** Criterios mínimos de evaluación de cada prueba (requerimiento, 1.2). */
export const EVIDENCE_CRITERIA = [
  'relevance',
  'chronology',
  'coherence',
  'sufficiency',
  'correspondence',
  'integrity',
] as const;

export type EvidenceCriterion = (typeof EVIDENCE_CRITERIA)[number];

/** Situaciones que el modelo debe señalar e impiden una recomendación definitiva. */
export const MODEL_ISSUE_KINDS = [
  'MISSING_DOCUMENT',
  'CONTRADICTION',
  'ILLEGIBLE_EVIDENCE',
  'AMBIGUOUS_RULE',
] as const;

/** Las que agrega el sistema al verificar la respuesta. */
export const SYSTEM_ISSUE_KINDS = [
  'UNREADABLE_EVIDENCE',
  'UNVERIFIED_CITATION',
  'NO_NORMATIVE_SOURCES',
] as const;

export type DefenseIssueKind =
  (typeof MODEL_ISSUE_KINDS)[number] | (typeof SYSTEM_ISSUE_KINDS)[number];

export interface CriterionAssessment {
  verdict: CriterionVerdict;
  note: string;
}

export interface EvidenceAssessment {
  /** Etiqueta de la prueba en la petición (`P1`, `P2`...). */
  evidenceLabel: string;
  criteria: Record<EvidenceCriterion, CriterionAssessment>;
}

export interface NormativeCitation {
  /** Etiqueta del documento normativo en la petición (`D1`, `D2`...). */
  documentLabel: string;
  article: string | null;
  numeral: string | null;
  page: string | null;
  excerpt: string;
}

export interface DefenseIssue {
  kind: DefenseIssueKind;
  description: string;
}

/** Concepto tal como lo devuelve el modelo (validado con `parseDefenseConcept`). */
export interface DefenseConcept {
  outcome: DefenseOutcome;
  /** Análisis probatorio, para el Consejo. */
  analysis: string;
  /** Comentario formal, apto para responder al propietario. */
  comment: string;
  evidenceAssessments: EvidenceAssessment[];
  citations: NormativeCitation[];
  issues: DefenseIssue[];
}

const stringField = { type: 'string' } as const;
const nullableString = { type: ['string', 'null'] } as const;
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const criterion = object({
  verdict: { type: 'string', enum: Object.values(CriterionVerdict) },
  note: stringField,
});

/** Esquema compatible con el modo estricto de Anthropic y OpenAI. */
export const DEFENSE_CONCEPT_SCHEMA: LlmOutputSchema = {
  name: 'defense_concept',
  jsonSchema: object({
    outcome: { type: 'string', enum: Object.values(DefenseOutcome) },
    analysis: stringField,
    comment: stringField,
    evidenceAssessments: {
      type: 'array',
      items: object({
        evidenceLabel: stringField,
        criteria: object(
          Object.fromEntries(EVIDENCE_CRITERIA.map((key) => [key, criterion])),
        ),
      }),
    },
    citations: {
      type: 'array',
      items: object({
        documentLabel: stringField,
        article: nullableString,
        numeral: nullableString,
        page: nullableString,
        excerpt: stringField,
      }),
    },
    issues: {
      type: 'array',
      items: object({
        kind: { type: 'string', enum: [...MODEL_ISSUE_KINDS] },
        description: stringField,
      }),
    },
  }),
};
