import type { LlmOutputSchema } from '../../../shared/ai';
import {
  deliveredSources,
  discardedCitationNotice,
  type LabeledSource,
  SourceRole,
  type VerifiedCitation,
  verifyCitations,
} from '../../ai-context/agent-kit/labeled-sources';
import {
  arrayOf,
  CITATION_JSON_SCHEMA,
  citationOf,
  enumField,
  list,
  type NormativeCitation,
  nullableString,
  oneOf,
  optionalText,
  record,
  stringField,
  strictObject,
  text,
  textList,
} from '../../ai-context/agent-kit/structured-output';
import type { FineRule } from '../rules/fine-rule';

export enum ClassificationOutcome {
  Classified = 'CLASSIFIED',
  /** El hecho no encaja en el catálogo, faltan datos o hay pruebas ilegibles. */
  Inconclusive = 'INCONCLUSIVE',
}

export const CLASSIFICATION_MODEL_ISSUES = [
  'NO_MATCHING_CONDUCT',
  'MISSING_INFORMATION',
  'AMBIGUOUS_FACTS',
  'ILLEGIBLE_EVIDENCE',
] as const;

export type ClassificationIssueKind =
  | (typeof CLASSIFICATION_MODEL_ISSUES)[number]
  | 'UNKNOWN_CONDUCT'
  | 'UNREADABLE_EVIDENCE'
  | 'UNVERIFIED_CITATION'
  | 'NO_NORMATIVE_SOURCES';

export interface ClassificationIssue {
  kind: ClassificationIssueKind;
  description: string;
}

export interface ProposedModifier {
  key: string;
  /** Pruebas (`P1`...) que acreditan la circunstancia. */
  evidenceLabels: string[];
  explanation: string;
}

export interface ConductAlternative {
  conductKey: string;
  difference: string;
}

/** Respuesta del modelo (validada con `parseFineClassification`). */
export interface FineClassificationOutput {
  outcome: ClassificationOutcome;
  conductKey: string | null;
  explanation: string;
  modifiers: ProposedModifier[];
  alternatives: ConductAlternative[];
  citations: NormativeCitation[];
  issues: ClassificationIssue[];
}

/** Clasificación verificada contra el catálogo y los documentos entregados. */
export interface VerifiedClassification extends Omit<
  FineClassificationOutput,
  'citations'
> {
  citations: VerifiedCitation[];
  adjustments: string[];
}

export const FINE_CLASSIFICATION_SCHEMA: LlmOutputSchema = {
  name: 'fine_classification',
  jsonSchema: strictObject({
    outcome: enumField(Object.values(ClassificationOutcome)),
    conductKey: nullableString,
    explanation: stringField,
    modifiers: arrayOf(
      strictObject({
        key: stringField,
        evidenceLabels: arrayOf(stringField),
        explanation: stringField,
      }),
    ),
    alternatives: arrayOf(
      strictObject({ conductKey: stringField, difference: stringField }),
    ),
    citations: arrayOf(CITATION_JSON_SCHEMA),
    issues: arrayOf(
      strictObject({
        kind: enumField(CLASSIFICATION_MODEL_ISSUES),
        description: stringField,
      }),
    ),
  }),
};

export function parseFineClassification(
  raw: unknown,
): FineClassificationOutput {
  const json = record(raw, 'clasificación');
  return {
    outcome: oneOf(
      Object.values(ClassificationOutcome),
      json.outcome,
      'outcome',
    ),
    conductKey: optionalText(json.conductKey, 'conductKey'),
    explanation: text(json.explanation, 'explanation'),
    modifiers: list(json.modifiers, 'modifiers', (entry, path) => {
      const modifier = record(entry, path);
      return {
        key: text(modifier.key, `${path}.key`),
        evidenceLabels: textList(
          modifier.evidenceLabels,
          `${path}.evidenceLabels`,
        ),
        explanation: text(modifier.explanation, `${path}.explanation`),
      };
    }),
    alternatives: list(json.alternatives, 'alternatives', (entry, path) => {
      const alternative = record(entry, path);
      return {
        conductKey: text(alternative.conductKey, `${path}.conductKey`),
        difference: text(alternative.difference, `${path}.difference`),
      };
    }),
    citations: list(json.citations, 'citations', citationOf),
    issues: list(json.issues, 'issues', (entry, path) => {
      const issue = record(entry, path);
      return {
        kind: oneOf(CLASSIFICATION_MODEL_ISSUES, issue.kind, `${path}.kind`),
        description: text(issue.description, `${path}.description`),
      };
    }),
  };
}

/**
 * Reglas que no se dejan al criterio del modelo:
 * - La conducta debe existir en el catálogo; si no, no hay clasificación (no
 *   se asimila a la «más parecida»).
 * - Un agravante o atenuante debe ser de esa conducta y estar acreditado por
 *   una prueba que el modelo recibió.
 * - Solo valen las citas a documentos normativos entregados.
 * - Con cualquier situación pendiente, el resultado es `INCONCLUSIVE`.
 */
export function verifyClassification(
  output: FineClassificationOutput,
  catalog: readonly FineRule[],
  sources: readonly LabeledSource[],
): VerifiedClassification {
  const adjustments: string[] = [];
  const issues: ClassificationIssue[] = [...output.issues];
  const delivered = deliveredSources(sources);

  let conductKey = output.conductKey;
  const rule = catalog.find(({ key }) => key === conductKey);
  if (conductKey && !rule) {
    issues.push({
      kind: 'UNKNOWN_CONDUCT',
      description: `La conducta «${conductKey}» no existe en la tabla de tasación vigente.`,
    });
    conductKey = null;
  }

  const modifiers = output.modifiers.flatMap((modifier) => {
    if (!rule?.modifiers.some(({ key }) => key === modifier.key)) {
      adjustments.push(
        `Se descartó «${modifier.key}»: no es un agravante ni atenuante de la conducta propuesta.`,
      );
      return [];
    }
    const evidenceLabels = modifier.evidenceLabels.filter(
      (label) => delivered.get(label)?.role === SourceRole.Evidence,
    );
    if (!evidenceLabels.length) {
      adjustments.push(
        `Se descartó «${modifier.key}»: ninguna prueba recibida lo acredita.`,
      );
      return [];
    }
    return [{ ...modifier, evidenceLabels }];
  });

  const alternatives = output.alternatives.filter(
    (alternative) =>
      alternative.conductKey !== conductKey &&
      catalog.some(({ key }) => key === alternative.conductKey),
  );

  const { citations, discarded } = verifyCitations(output.citations, sources);
  issues.push(
    ...discarded.map((label) => ({
      kind: 'UNVERIFIED_CITATION' as const,
      description: discardedCitationNotice(label),
    })),
  );
  for (const source of sources) {
    if (source.role === SourceRole.Evidence && source.omission) {
      issues.push({
        kind: 'UNREADABLE_EVIDENCE',
        description: `La prueba «${source.name}» (${source.fileName}) no se pudo evaluar (${source.omission}).`,
      });
    }
  }

  const classified = output.outcome === ClassificationOutcome.Classified;
  if (classified && conductKey && !citations.length) {
    issues.push({
      kind: 'NO_NORMATIVE_SOURCES',
      description:
        'La clasificación no cita la norma que tipifica la conducta.',
    });
  }
  let outcome = output.outcome;
  if (classified && (!conductKey || issues.length > 0)) {
    outcome = ClassificationOutcome.Inconclusive;
    adjustments.push(
      'El modelo clasificó el hecho, pero hay situaciones pendientes; el resultado se cambió a INCONCLUSIVE.',
    );
  }

  return {
    outcome,
    conductKey,
    explanation: output.explanation,
    modifiers,
    alternatives,
    citations,
    issues,
    adjustments,
  };
}
