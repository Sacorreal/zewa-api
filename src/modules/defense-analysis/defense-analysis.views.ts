import { STALE_RUN_MS } from '../ai-context/agent-kit/agent-run';
import type { DefenseOutcome } from './agent/defense-concept';
import type { DefenseSource } from './agent/defense-sources';
import {
  type DefenseAnalysis,
  type DefenseAnalysisFindings,
  DefenseAnalysisStatus,
} from './entities/defense-analysis.entity';
import type { DefenseAnalysisRevision } from './entities/defense-analysis-revision.entity';
import type { DefenseStage } from './defense-stage';
import type {
  CouncilDecisionStage,
  DefenseDecision,
  DefenseDecisionType,
} from './entities/defense-decision.entity';

/**
 * Un análisis que sigue `RUNNING` pasado este tiempo quedó huérfano (p. ej.
 * reinicio del servidor): se muestra y se trata como fallido.
 */
export const STALE_ANALYSIS_MS = STALE_RUN_MS;
export const STALE_ANALYSIS_REASON =
  'El análisis se interrumpió antes de terminar. Puedes solicitarlo de nuevo.';

export const isStale = (analysis: DefenseAnalysis, now = new Date()): boolean =>
  analysis.status === DefenseAnalysisStatus.Running &&
  now.getTime() - analysis.createdAt.getTime() > STALE_ANALYSIS_MS;

export interface DefenseAnalysisSummaryView {
  id: string;
  stage: DefenseStage;
  status: DefenseAnalysisStatus;
  outcome: DefenseOutcome | null;
  provider: string | null;
  model: string | null;
  failureReason: string | null;
  requestedAt: Date;
  completedAt: Date | null;
}

export interface DefenseRevisionView {
  id: string;
  comment: string;
  editedBy: { id: string; email: string | null };
  createdAt: Date;
}

export interface DefenseAnalysisView
  extends DefenseAnalysisSummaryView, Partial<DefenseAnalysisFindings> {
  analysis: string | null;
  /** Lo que escribió el agente; nunca cambia. */
  originalComment: string | null;
  /** Última edición o, si no hay, el original: es el que se copia para responder. */
  currentComment: string | null;
  sources: DefenseSource[];
  revisions: DefenseRevisionView[];
  usage: { inputTokens: number; outputTokens: number } | null;
}

export interface DefenseDecisionView {
  id: string;
  stage: CouncilDecisionStage;
  analysisId: string | null;
  decision: DefenseDecisionType;
  notes: string | null;
  finalComment: string | null;
  minutesNumber: string;
  sessionDate: string;
  decidedById: string;
  decidedAt: Date;
}

export function toSummaryView(
  analysis: DefenseAnalysis,
): DefenseAnalysisSummaryView {
  const stale = isStale(analysis);
  return {
    id: analysis.id,
    stage: analysis.stage,
    status: stale ? DefenseAnalysisStatus.Failed : analysis.status,
    outcome: analysis.outcome,
    provider: analysis.provider,
    model: analysis.model,
    failureReason: stale ? STALE_ANALYSIS_REASON : analysis.failureReason,
    requestedAt: analysis.createdAt,
    completedAt: analysis.completedAt,
  };
}

/** `revisions` en orden cronológico. */
export const currentCommentOf = (
  analysis: DefenseAnalysis,
  revisions: readonly DefenseAnalysisRevision[],
): string | null => revisions.at(-1)?.comment ?? analysis.originalComment;

export function toAnalysisView(
  analysis: DefenseAnalysis,
  revisions: readonly DefenseAnalysisRevision[],
): DefenseAnalysisView {
  return {
    ...toSummaryView(analysis),
    ...analysis.findings,
    analysis: analysis.analysis,
    originalComment: analysis.originalComment,
    currentComment: currentCommentOf(analysis, revisions),
    sources: analysis.sources ?? [],
    revisions: revisions.map((revision) => ({
      id: revision.id,
      comment: revision.comment,
      editedBy: {
        id: revision.editedById,
        email: revision.editedBy?.email ?? null,
      },
      createdAt: revision.createdAt,
    })),
    usage:
      analysis.inputTokens === null || analysis.outputTokens === null
        ? null
        : {
            inputTokens: analysis.inputTokens,
            outputTokens: analysis.outputTokens,
          },
  };
}

export const toDecisionView = (
  decision: DefenseDecision,
): DefenseDecisionView => ({
  id: decision.id,
  stage: decision.stage,
  analysisId: decision.analysisId,
  decision: decision.decision,
  notes: decision.notes,
  finalComment: decision.finalComment,
  minutesNumber: decision.minutesNumber,
  sessionDate: decision.sessionDate,
  decidedById: decision.decidedById,
  decidedAt: decision.decidedAt,
});
