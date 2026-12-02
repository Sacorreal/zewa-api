import {
  type CriterionAssessment,
  type DefenseConcept,
  type DefenseIssue,
  DefenseOutcome,
  type EvidenceCriterion,
} from './defense-concept';
import {
  type DefenseSource,
  DefenseSourceRole,
  isNormative,
} from './defense-sources';

export interface VerifiedCitation {
  documentLabel: string;
  documentId: string;
  documentName: string;
  article: string | null;
  numeral: string | null;
  page: string | null;
  excerpt: string;
}

export interface VerifiedEvidenceAssessment {
  evidenceLabel: string;
  documentId: string;
  documentName: string;
  criteria: Record<EvidenceCriterion, CriterionAssessment>;
}

/** Concepto verificado contra los documentos que realmente recibió el modelo. */
export interface VerifiedConcept {
  outcome: DefenseOutcome;
  analysis: string;
  comment: string;
  evidenceAssessments: VerifiedEvidenceAssessment[];
  citations: VerifiedCitation[];
  issues: DefenseIssue[];
  /** Correcciones que hizo el sistema sobre la respuesta del modelo. */
  adjustments: string[];
}

const INCONCLUSIVE_HEADER =
  'Concepto: NO es posible emitir una recomendación definitiva. Se identificaron situaciones que deben subsanarse o revisarse por el Consejo de Administración antes de decidir (ver observaciones del análisis).';

const delivered = (sources: readonly DefenseSource[]) =>
  new Map(
    sources
      .filter((source) => source.omission === null)
      .map((source) => [source.label, source]),
  );

/**
 * Reglas que no se dejan al criterio del modelo:
 * - Solo valen las citas a documentos normativos que recibió (no inventar fuentes).
 * - Una prueba que no se pudo leer impide concluir (integridad documental).
 * - Sin fuentes normativas citadas no hay recomendación definitiva.
 * - Con cualquier situación pendiente, el resultado es `INCONCLUSIVE`: la
 *   falta de información nunca se vuelve una conclusión desfavorable.
 */
export function verifyConcept(
  concept: DefenseConcept,
  sources: readonly DefenseSource[],
): VerifiedConcept {
  const available = delivered(sources);
  const issues = [...concept.issues];
  const adjustments: string[] = [];

  const citations: VerifiedCitation[] = [];
  for (const citation of concept.citations) {
    const source = available.get(citation.documentLabel);
    if (!source || !isNormative(source)) {
      issues.push({
        kind: 'UNVERIFIED_CITATION',
        description: `Se descartó una cita a «${citation.documentLabel}», que no corresponde a un documento normativo consultado.`,
      });
      continue;
    }
    citations.push({
      ...citation,
      documentId: source.documentId,
      documentName: source.name,
    });
  }

  const evidenceAssessments: VerifiedEvidenceAssessment[] = [];
  for (const assessment of concept.evidenceAssessments) {
    const source = available.get(assessment.evidenceLabel);
    if (source?.role !== DefenseSourceRole.Evidence) {
      adjustments.push(
        `Se descartó la evaluación de «${assessment.evidenceLabel}», que no es una prueba del expediente.`,
      );
      continue;
    }
    evidenceAssessments.push({
      ...assessment,
      documentId: source.documentId,
      documentName: source.name,
    });
  }

  for (const source of sources) {
    if (source.role === DefenseSourceRole.Evidence && source.omission) {
      issues.push({
        kind: 'UNREADABLE_EVIDENCE',
        description: `La prueba «${source.name}» (${source.fileName}) no se pudo evaluar (${source.omission}).`,
      });
    }
  }

  const definitive = concept.outcome !== DefenseOutcome.Inconclusive;
  if (definitive && citations.length === 0) {
    issues.push({
      kind: 'NO_NORMATIVE_SOURCES',
      description:
        'El concepto no cita disposiciones de los documentos normativos consultados.',
    });
  }

  let outcome = concept.outcome;
  let comment = concept.comment;
  if (definitive && issues.length > 0) {
    outcome = DefenseOutcome.Inconclusive;
    comment = `${INCONCLUSIVE_HEADER}\n\n${concept.comment}`;
    adjustments.push(
      `El modelo recomendó ${concept.outcome}, pero hay situaciones pendientes; el resultado se cambió a ${DefenseOutcome.Inconclusive}.`,
    );
  }

  return {
    outcome,
    analysis: concept.analysis,
    comment,
    evidenceAssessments,
    citations,
    issues,
    adjustments,
  };
}
