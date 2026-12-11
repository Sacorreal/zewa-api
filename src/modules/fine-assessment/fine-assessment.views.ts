import { AgentRunStatus, isStaleRun } from '../ai-context/agent-kit/agent-run';
import type {
  LabeledSource,
  VerifiedCitation,
} from '../ai-context/agent-kit/labeled-sources';
import type { ConductEvaluation } from './classification/conduct-evaluation';
import type { FineClassificationResult } from './classification/fine-suggestions';
import type { FineAgentRun } from './entities/fine-agent-run.entity';
import type { FineAssessment } from './entities/fine-assessment.entity';
import type { FineClassificationConfirmation } from './entities/fine-classification-confirmation.entity';
import type { FineClassification } from './entities/fine-classification.entity';
import type { FineScheduleProposal } from './entities/fine-schedule-proposal.entity';
import type {
  FineSchedule,
  ScheduleSourceFingerprint,
} from './entities/fine-schedule.entity';
import type { FixedFineBreakdown } from './rules/fine-calculator';
import type { ConciliationDecision } from './rules/fine-conciliation';
import type {
  FineModifier,
  FineRule,
  FineSanctionKind,
  NonPecuniaryMeasure,
} from './rules/fine-rule';
import type { VerifiedScheduleProposal } from './schedule/fine-schedule-proposal';

export const STALE_RUN_REASON =
  'El agente se interrumpió antes de terminar. Puedes solicitarlo de nuevo.';

export interface FineRunSummaryView {
  id: string;
  status: AgentRunStatus;
  provider: string | null;
  model: string | null;
  failureReason: string | null;
  requestedAt: Date;
  completedAt: Date | null;
}

interface FineRunDetail {
  sources: LabeledSource[];
  usage: { inputTokens: number; outputTokens: number } | null;
}

export interface FineProposalSummaryView extends FineRunSummaryView {
  assemblyId: string | null;
  requestedById: string;
  /** `null` si quien la pidió ya no es miembro del conjunto. */
  requestedByName: string | null;
}

export interface FineProposalView
  extends FineProposalSummaryView, FineRunDetail {
  proposal: VerifiedScheduleProposal | null;
}

export interface FineClassificationSummaryView extends FineRunSummaryView {
  scheduleId: string;
}

export interface FineClassificationView
  extends FineClassificationSummaryView, FineRunDetail {
  result: FineClassificationResult | null;
}

export interface FineScheduleView {
  id: string;
  assemblyId: string | null;
  version: number;
  rules: FineRule[];
  sourceFingerprints: ScheduleSourceFingerprint[];
  proposalId: string | null;
  justification: string | null;
  confirmedById: string;
  /** `null` si quien la confirmó ya no es miembro del conjunto. */
  confirmedByName: string | null;
  confirmedAt: Date;
  /** Valores que superan el tope legal: al tasar se limitan. */
  warnings: string[];
}

export interface CurrentFineScheduleView extends FineScheduleView {
  /** Algún documento normativo cambió desde la confirmación: conviene proponer otra. */
  outdated: boolean;
}

export interface FineConfirmationView {
  id: string;
  classificationId: string | null;
  scheduleId: string;
  conductKey: string;
  /** Nombre de la conducta en la versión de la tabla con la que se confirmó. */
  conductName: string;
  modifierKeys: string[];
  /** Agravantes y atenuantes confirmados, con su etiqueta y porcentaje. */
  modifiers: Omit<FineModifier, 'citations'>[];
  justification: string | null;
  conciliation: ConciliationDecision | null;
  confirmedById: string;
  /** `null` si quien confirmó ya no es miembro del conjunto. */
  confirmedByName: string | null;
  confirmedAt: Date;
}

/** Conducta del catálogo con lo que resultaría de elegirla (sin modificadores). */
export interface ClassificationConductView extends ConductEvaluation {
  key: string;
  name: string;
  description: string | null;
  citations: VerifiedCitation[];
  modifiers: FineModifier[];
}

/** Catálogo con el que el Consejo confirma o clasifica a mano (CA-24). */
export interface ClassificationOptionsView {
  scheduleId: string;
  version: number;
  conducts: ClassificationConductView[];
}

export interface FineAssessmentView {
  id: string;
  scheduleId: string | null;
  rule: FineRule;
  breakdown: FixedFineBreakdown;
  sanctionKind: FineSanctionKind;
  /** Solo la multa. */
  amount: number | null;
  equivalence: string | null;
  /** Solo la sanción no pecuniaria. */
  measure: NonPecuniaryMeasure | null;
  basis: string;
  conduct: string | null;
  assessedById: string | null;
  assessedAt: Date;
}

function runSummary(run: FineAgentRun): FineRunSummaryView {
  const stale = isStaleRun(run);
  return {
    id: run.id,
    status: stale ? AgentRunStatus.Failed : run.status,
    provider: run.provider,
    model: run.model,
    failureReason: stale ? STALE_RUN_REASON : run.failureReason,
    requestedAt: run.createdAt,
    completedAt: run.completedAt,
  };
}

const runDetail = (run: FineAgentRun): FineRunDetail => ({
  sources: run.sources ?? [],
  usage:
    run.inputTokens === null || run.outputTokens === null
      ? null
      : { inputTokens: run.inputTokens, outputTokens: run.outputTokens },
});

export const toProposalSummaryView = (
  proposal: FineScheduleProposal,
  requestedByName: string | null,
): FineProposalSummaryView => ({
  ...runSummary(proposal),
  assemblyId: proposal.assemblyId,
  requestedById: proposal.requestedById,
  requestedByName,
});

export const toProposalView = (
  proposal: FineScheduleProposal,
  requestedByName: string | null,
): FineProposalView => ({
  ...toProposalSummaryView(proposal, requestedByName),
  ...runDetail(proposal),
  proposal: proposal.proposal,
});

export const toClassificationSummaryView = (
  classification: FineClassification,
): FineClassificationSummaryView => ({
  ...runSummary(classification),
  scheduleId: classification.scheduleId,
});

export const toClassificationView = (
  classification: FineClassification,
): FineClassificationView => ({
  ...toClassificationSummaryView(classification),
  ...runDetail(classification),
  result: classification.result,
});

export const toScheduleView = (
  schedule: FineSchedule,
  warnings: string[],
  confirmedByName: string | null,
): FineScheduleView => ({
  id: schedule.id,
  assemblyId: schedule.assemblyId,
  version: schedule.version,
  rules: schedule.rules,
  sourceFingerprints: schedule.sourceFingerprints,
  proposalId: schedule.proposalId,
  justification: schedule.justification,
  confirmedById: schedule.confirmedById,
  confirmedByName,
  confirmedAt: schedule.confirmedAt,
  warnings,
});

export const toConfirmationView = (
  confirmation: FineClassificationConfirmation,
  rule: FineRule | null,
  confirmedByName: string | null,
): FineConfirmationView => ({
  id: confirmation.id,
  classificationId: confirmation.classificationId,
  scheduleId: confirmation.scheduleId,
  conductKey: confirmation.conductKey,
  conductName: rule?.conduct?.name ?? confirmation.conductKey,
  modifierKeys: confirmation.modifierKeys,
  modifiers: (rule?.modifiers ?? [])
    .filter(({ key }) => confirmation.modifierKeys.includes(key))
    .map(({ key, label, kind, percent }) => ({ key, label, kind, percent })),
  justification: confirmation.justification,
  conciliation: confirmation.conciliation,
  confirmedById: confirmation.confirmedById,
  confirmedByName,
  confirmedAt: confirmation.confirmedAt,
});

export const toAssessmentView = (
  assessment: FineAssessment,
): FineAssessmentView => ({
  id: assessment.id,
  scheduleId: assessment.scheduleId,
  rule: assessment.rule,
  breakdown: assessment.breakdown,
  sanctionKind: assessment.sanctionKind,
  amount: assessment.amount,
  equivalence: assessment.equivalence,
  measure: assessment.measure,
  basis: assessment.basis,
  conduct: assessment.conduct,
  assessedById: assessment.assessedById,
  assessedAt: assessment.assessedAt,
});

export const toConductView = (
  rule: FineRule,
  evaluation: ConductEvaluation,
): ClassificationConductView => ({
  key: rule.key,
  name: rule.conduct?.name ?? rule.key,
  description: rule.conduct?.description ?? null,
  citations: rule.citations,
  modifiers: rule.modifiers,
  ...evaluation,
});
