import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { DefenseAnalysisQueryService } from './defense-analysis-query.service';
import {
  type DefenseDecisionView,
  toDecisionView,
} from './defense-analysis.views';
import {
  CouncilDecisionStage,
  DECISIONS_BY_STAGE,
  DefenseDecisionType,
  DefenseStage,
} from './defense-stage';
import {
  DEFENSE_DECISION_STAGE_UNIQUE,
  DefenseDecision,
} from './entities/defense-decision.entity';
import { DefenseAnalysisStatus } from './entities/defense-analysis.entity';

export interface CouncilDecisionInput {
  tenantId: string;
  processId: string;
  stage: CouncilDecisionStage;
  decision: DefenseDecisionType;
  /** [CONCEPTO CONSEJO]: obligatorio salvo al imponer sin descargos (el flujo decide si lo exige). */
  concept: string | null;
  minutesNumber: string;
  sessionDate: string;
  analysisId: string | null;
  notes: string | null;
}

const ANALYSIS_STAGE: Partial<Record<CouncilDecisionStage, DefenseStage>> = {
  [CouncilDecisionStage.Defense]: DefenseStage.Defense,
  [CouncilDecisionStage.Appeal]: DefenseStage.Appeal,
};

/**
 * Registro de la decisión del Consejo en una etapa del proceso (una por
 * etapa, inmutable). Lo usan los flujos dentro de su transacción, porque la
 * decisión cambia el estado del expediente y genera sus documentos.
 */
@Injectable()
export class CouncilDecisions {
  constructor(
    private readonly queries: DefenseAnalysisQueryService,
    private readonly audit: AuditService,
  ) {}

  async record(
    manager: EntityManager,
    input: CouncilDecisionInput,
    actor: AuditActor,
  ): Promise<DefenseDecisionView> {
    const { tenantId, processId, stage, decision, analysisId } = input;
    if (!DECISIONS_BY_STAGE[stage].includes(decision)) {
      throw new BadRequestException(
        'La decisión no corresponde a la etapa del proceso.',
      );
    }
    const concept = input.concept?.trim() || null;
    const conceptOptional =
      stage === CouncilDecisionStage.NoDefense &&
      decision === DefenseDecisionType.Impose;
    if (!conceptOptional && !concept) {
      throw new BadRequestException('Escribe el concepto del Consejo.');
    }
    if (analysisId) await this.assertAnalysis(manager, input);

    try {
      const repository = manager.getRepository(DefenseDecision);
      const saved = await repository.save(
        repository.create({
          tenantId,
          sanctionProcessId: processId,
          stage,
          analysisId,
          decision,
          notes: input.notes?.trim() || null,
          finalComment: concept,
          minutesNumber: input.minutesNumber.trim(),
          sessionDate: input.sessionDate,
          decidedById: actor.actorUserId,
        }),
      );
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.DefenseDecisionRecorded,
          entityType: AuditEntityType.DefenseDecision,
          entityId: saved.id,
          newValues: {
            sanctionProcessId: processId,
            stage,
            decision,
            analysisId,
            minutesNumber: saved.minutesNumber,
            sessionDate: saved.sessionDate,
          },
          meta: actor.meta,
        },
        manager,
      );
      return toDecisionView(saved);
    } catch (error) {
      if (isUniqueViolation(error, DEFENSE_DECISION_STAGE_UNIQUE)) {
        throw new ConflictException(
          'El Consejo ya registró su decisión en esta etapa del proceso.',
        );
      }
      throw error;
    }
  }

  /** El análisis debe ser del proceso, de la misma etapa y estar terminado. */
  private async assertAnalysis(
    manager: EntityManager,
    { tenantId, processId, stage, analysisId }: CouncilDecisionInput,
  ): Promise<void> {
    const analysis = await this.queries.findOrFail(
      tenantId,
      processId,
      analysisId!,
      manager,
    );
    if (
      analysis.stage !== ANALYSIS_STAGE[stage] ||
      analysis.status !== DefenseAnalysisStatus.Completed
    ) {
      throw new BadRequestException(
        'El análisis elegido no es un concepto terminado de esta etapa.',
      );
    }
  }
}
