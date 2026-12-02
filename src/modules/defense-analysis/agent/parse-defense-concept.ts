import { LlmInvalidOutputError } from '../../../shared/ai';
import {
  type CriterionAssessment,
  CriterionVerdict,
  type DefenseConcept,
  type DefenseIssue,
  DefenseOutcome,
  EVIDENCE_CRITERIA,
  type EvidenceAssessment,
  MODEL_ISSUE_KINDS,
  type NormativeCitation,
} from './defense-concept';

type Json = Record<string, unknown>;

const fail = (path: string): never => {
  throw new LlmInvalidOutputError(`campo inválido: ${path}`);
};

const record = (value: unknown, path: string): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : fail(path);

const text = (value: unknown, path: string): string =>
  typeof value === 'string' && value.trim() ? value.trim() : fail(path);

const optionalText = (value: unknown, path: string): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return fail(path);
  return value.trim() || null;
};

const oneOf = <T extends string>(
  allowed: readonly T[],
  value: unknown,
  path: string,
): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fail(path);

const list = <T>(
  value: unknown,
  path: string,
  item: (entry: unknown, path: string) => T,
): T[] =>
  Array.isArray(value)
    ? value.map((entry, index) => item(entry, `${path}[${index}]`))
    : fail(path);

const criterionOf = (value: unknown, path: string): CriterionAssessment => {
  const json = record(value, path);
  return {
    verdict: oneOf(
      Object.values(CriterionVerdict),
      json.verdict,
      `${path}.verdict`,
    ),
    note: text(json.note, `${path}.note`),
  };
};

const assessmentOf = (value: unknown, path: string): EvidenceAssessment => {
  const json = record(value, path);
  const criteria = record(json.criteria, `${path}.criteria`);
  return {
    evidenceLabel: text(json.evidenceLabel, `${path}.evidenceLabel`),
    criteria: Object.fromEntries(
      EVIDENCE_CRITERIA.map((key) => [
        key,
        criterionOf(criteria[key], `${path}.criteria.${key}`),
      ]),
    ) as EvidenceAssessment['criteria'],
  };
};

const citationOf = (value: unknown, path: string): NormativeCitation => {
  const json = record(value, path);
  return {
    documentLabel: text(json.documentLabel, `${path}.documentLabel`),
    article: optionalText(json.article, `${path}.article`),
    numeral: optionalText(json.numeral, `${path}.numeral`),
    page: optionalText(json.page, `${path}.page`),
    excerpt: text(json.excerpt, `${path}.excerpt`),
  };
};

const issueOf = (value: unknown, path: string): DefenseIssue => {
  const json = record(value, path);
  return {
    kind: oneOf(MODEL_ISSUE_KINDS, json.kind, `${path}.kind`),
    description: text(json.description, `${path}.description`),
  };
};

/** Valida la salida del modelo contra `DEFENSE_CONCEPT_SCHEMA`, sin confiar en el proveedor. */
export function parseDefenseConcept(raw: unknown): DefenseConcept {
  const json = record(raw, 'concepto');
  return {
    outcome: oneOf(Object.values(DefenseOutcome), json.outcome, 'outcome'),
    analysis: text(json.analysis, 'analysis'),
    comment: text(json.comment, 'comment'),
    evidenceAssessments: list(
      json.evidenceAssessments,
      'evidenceAssessments',
      assessmentOf,
    ),
    citations: list(json.citations, 'citations', citationOf),
    issues: list(json.issues, 'issues', issueOf),
  };
}
