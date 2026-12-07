import {
  citationOf,
  list,
  oneOf,
  record,
  text,
} from '../../ai-context/agent-kit/structured-output';
import {
  type CriterionAssessment,
  CriterionVerdict,
  type DefenseConcept,
  type DefenseIssue,
  DefenseOutcome,
  EVIDENCE_CRITERIA,
  type EvidenceAssessment,
  MODEL_ISSUE_KINDS,
} from './defense-concept';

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
