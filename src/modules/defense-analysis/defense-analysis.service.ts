import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, type EntityManager, LessThan } from 'typeorm';
import {
  LLM_OPTIONS,
  LlmInvalidOutputError,
  type LlmOptions,
  LlmRefusalError,
  LlmRequestError,
  LlmUnavailableError,
} from '../../shared/ai';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { EventBusService } from '../../shared/events';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import type { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import {
  type DefenseAnalysisResult,
  DefenseAnalystAgent,
} from './agent/defense-analyst.agent';
import type { DefenseCaseFile } from './case-file/defense-case-file';
import { DefenseCaseFileRegistry } from './case-file/defense-case-file.registry';
import { DefenseAnalysisQueryService } from './defense-analysis-query.service';
import {
  currentCommentOf,
  type DefenseAnalysisView,
  type DefenseDecisionView,
  STALE_ANALYSIS_MS,
  STALE_ANALYSIS_REASON,
  toAnalysisView,
  toDecisionView,
} from './defense-analysis.views';
import type { RecordDefenseDecisionDto } from './dto/defense-analysis.dto';
import { DefenseAnalysisRevision } from './entities/defense-analysis-revision.entity';
import {
  DEFENSE_ANALYSIS_RUNNING_UNIQUE,
  DefenseAnalysis,
  DefenseAnalysisStatus,
} from './entities/defense-analysis.entity';
import {
  DEFENSE_DECISION_PROCESS_UNIQUE,
  DefenseDecision,
} from './entities/defense-decision.entity';

const ALREADY_DECIDED =
  'Ya se registró la decisión del Consejo sobre estos descargos.';
const NOT_COMPLETED =
  'El análisis aún no tiene un concepto terminado (está en curso o falló).';
const UNEXPECTED_FAILURE = 'Error inesperado al ejecutar el análisis.';

/** Fallos conocidos cuyo mensaje es seguro mostrar al administrador. */
const REPORTABLE_ERRORS = [
  LlmUnavailableError,
  LlmRequestError,
  LlmRefusalError,
  LlmInvalidOutputError,
  ConflictException,
];

const failureReasonOf = (error: unknown): string =>
  REPORTABLE_ERRORS.some((type) => error instanceof type)
    ? (error as Error).message
    : UNEXPECTED_FAILURE;

/**
 * Ciclo de vida del análisis de descargos: el administrador lo solicita, el
 * agente lo ejecuta fuera de la petición HTTP, el comentario se edita con
 * trazabilidad y se registra la decisión del Consejo. Nada de esto cambia el
 * estado del proceso sancionatorio.
 */
@Injectable()
export class DefenseAnalysisService {
  private readonly logger = new Logger(DefenseAnalysisService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: DefenseAnalysisQueryService,
    private readonly caseFiles: DefenseCaseFileRegistry,
    private readonly agent: DefenseAnalystAgent,
    private readonly audit: AuditService,
    private readonly eventBus: EventBusService,
    @Inject(LLM_OPTIONS) private readonly llm: LlmOptions,
  ) {}

  /** Reserva el análisis (`RUNNING`) y lo pone en marcha. */
  async start(
    tenantId: string,
    processId: string,
    actor: AuditActor,
  ): Promise<DefenseAnalysisView> {
    if (!this.llm.provider) {
      throw new ServiceUnavailableException(new LlmUnavailableError().message);
    }
    const process = await this.queries.findProcessOrFail(tenantId, processId);
    await this.caseFileOf(tenantId, process);

    const analysis = await this.runningTransaction(async (manager) => {
      if (await this.queries.hasDecision(tenantId, processId, manager)) {
        throw new ConflictException(ALREADY_DECIDED);
      }
      await this.failStale(manager, tenantId, processId);
      const repository = manager.getRepository(DefenseAnalysis);
      const created = await repository.save(
        repository.create({
          tenantId,
          sanctionProcessId: processId,
          status: DefenseAnalysisStatus.Running,
          requestedById: actor.actorUserId,
        }),
      );
      await this.record(manager, actor, created, {
        action: AuditAction.DefenseAnalysisRequested,
        newValues: {
          sanctionProcessId: processId,
          provider: this.llm.provider,
        },
      });
      return created;
    });

    this.eventBus.emit('defense-analysis.requested', {
      analysisId: analysis.id,
      tenantId,
    });
    return toAnalysisView(analysis, []);
  }

  /** Ejecuta el agente; nunca lanza: el resultado o el fallo quedan en el análisis. */
  async run(tenantId: string, analysisId: string): Promise<void> {
    const analysis = await this.dataSource
      .getRepository(DefenseAnalysis)
      .findOneBy({ tenantId, id: analysisId });
    if (analysis?.status !== DefenseAnalysisStatus.Running) return;

    let result: DefenseAnalysisResult;
    try {
      const process = await this.queries.findProcessOrFail(
        tenantId,
        analysis.sanctionProcessId,
      );
      const caseFile = await this.caseFileOf(tenantId, process);
      result = await this.agent.analyze(tenantId, caseFile);
    } catch (error) {
      this.logger.error(
        `Falló el análisis de descargos ${analysisId}`,
        error instanceof Error ? error.stack : String(error),
      );
      await this.finish(analysis, {
        status: DefenseAnalysisStatus.Failed,
        failureReason: failureReasonOf(error),
      });
      return;
    }
    await this.finish(analysis, completedValues(result));
  }

  /** Nueva versión del comentario; el original del agente se conserva. */
  async revise(
    tenantId: string,
    processId: string,
    analysisId: string,
    comment: string,
    actor: AuditActor,
  ): Promise<DefenseAnalysisView> {
    return this.dataSource.transaction(async (manager) => {
      const analysis = await this.completedAnalysis(
        manager,
        tenantId,
        processId,
        analysisId,
      );
      if (await this.queries.hasDecision(tenantId, processId, manager)) {
        throw new ConflictException(
          `${ALREADY_DECIDED} El comentario ya no se edita.`,
        );
      }
      const repository = manager.getRepository(DefenseAnalysisRevision);
      const revision = await repository.save(
        repository.create({
          tenantId,
          analysisId,
          comment: comment.trim(),
          editedById: actor.actorUserId,
        }),
      );
      await this.record(manager, actor, analysis, {
        action: AuditAction.DefenseConceptEdited,
        newValues: { revisionId: revision.id, length: revision.comment.length },
      });
      return toAnalysisView(
        analysis,
        await this.queries.revisionsOf(analysis, manager),
      );
    });
  }

  /** Registra la decisión adoptada por el Consejo, con el comentario vigente. */
  async decide(
    tenantId: string,
    processId: string,
    { analysisId, decision, notes }: RecordDefenseDecisionDto,
    actor: AuditActor,
  ): Promise<DefenseDecisionView> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const analysis = await this.completedAnalysis(
          manager,
          tenantId,
          processId,
          analysisId,
        );
        const revisions = await this.queries.revisionsOf(analysis, manager);
        const repository = manager.getRepository(DefenseDecision);
        const saved = await repository.save(
          repository.create({
            tenantId,
            sanctionProcessId: processId,
            analysisId,
            decision,
            notes: notes?.trim() || null,
            finalComment: currentCommentOf(analysis, revisions)!,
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
              analysisId,
              decision,
              recommendedOutcome: analysis.outcome,
            },
            meta: actor.meta,
          },
          manager,
        );
        return toDecisionView(saved);
      });
    } catch (error) {
      if (isUniqueViolation(error, DEFENSE_DECISION_PROCESS_UNIQUE)) {
        throw new ConflictException(ALREADY_DECIDED);
      }
      throw error;
    }
  }

  /**
   * Expediente de descargos del proceso. 409 si su tipo aún no admite
   * análisis (no hay fuente registrada) o si no hay descargos presentados.
   */
  private async caseFileOf(
    tenantId: string,
    process: SanctionProcess,
  ): Promise<DefenseCaseFile> {
    const source = this.caseFiles.find(process.type);
    if (!source) {
      throw new ConflictException(
        'Este tipo de proceso aún no tiene descargos para analizar.',
      );
    }
    const caseFile = await source.load(tenantId, process.id);
    if (!caseFile) {
      throw new ConflictException(
        'El propietario aún no ha presentado descargos en este proceso.',
      );
    }
    return caseFile;
  }

  private async completedAnalysis(
    manager: EntityManager,
    tenantId: string,
    processId: string,
    analysisId: string,
  ): Promise<DefenseAnalysis> {
    const analysis = await this.queries.findOrFail(
      tenantId,
      processId,
      analysisId,
      manager,
    );
    if (analysis.status !== DefenseAnalysisStatus.Completed) {
      throw new ConflictException(NOT_COMPLETED);
    }
    return analysis;
  }

  /** Libera el cupo de un análisis huérfano (p. ej. tras un reinicio). */
  private async failStale(
    manager: EntityManager,
    tenantId: string,
    processId: string,
  ): Promise<void> {
    await manager.getRepository(DefenseAnalysis).update(
      {
        tenantId,
        sanctionProcessId: processId,
        status: DefenseAnalysisStatus.Running,
        createdAt: LessThan(new Date(Date.now() - STALE_ANALYSIS_MS)),
      },
      {
        status: DefenseAnalysisStatus.Failed,
        failureReason: STALE_ANALYSIS_REASON,
        completedAt: new Date(),
      },
    );
  }

  private async finish(
    analysis: DefenseAnalysis,
    values: Partial<DefenseAnalysis>,
  ): Promise<void> {
    const completed = values.status === DefenseAnalysisStatus.Completed;
    await this.dataSource.transaction(async (manager) => {
      const updated = await manager
        .getRepository(DefenseAnalysis)
        .update(
          { id: analysis.id, status: DefenseAnalysisStatus.Running },
          { ...values, completedAt: new Date() },
        );
      if (!updated.affected) return;
      await this.record(
        manager,
        {
          actorUserId: analysis.requestedById,
          meta: { ipAddress: null, userAgent: null },
        },
        analysis,
        {
          action: completed
            ? AuditAction.DefenseAnalysisCompleted
            : AuditAction.DefenseAnalysisFailed,
          newValues: completed
            ? {
                outcome: values.outcome,
                provider: values.provider,
                model: values.model,
                sources: values.sources?.length ?? 0,
              }
            : { failureReason: values.failureReason },
        },
      );
    });
  }

  /** Traduce a 409 el choque con otro análisis en curso (también simultáneo). */
  private async runningTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.dataSource.transaction(work);
    } catch (error) {
      if (isUniqueViolation(error, DEFENSE_ANALYSIS_RUNNING_UNIQUE)) {
        throw new ConflictException(
          'Ya hay un análisis de descargos en curso para este proceso.',
        );
      }
      throw error;
    }
  }

  private record(
    manager: EntityManager,
    actor: AuditActor,
    analysis: DefenseAnalysis,
    entry: {
      action: AuditAction;
      newValues: AuditValues;
    },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId: analysis.tenantId,
        entityType: AuditEntityType.DefenseAnalysis,
        entityId: analysis.id,
        meta: actor.meta,
        ...entry,
      },
      manager,
    );
  }
}

function completedValues({
  concept,
  sources,
  provider,
  model,
  usage,
}: DefenseAnalysisResult): Partial<DefenseAnalysis> {
  return {
    status: DefenseAnalysisStatus.Completed,
    outcome: concept.outcome,
    analysis: concept.analysis,
    originalComment: concept.comment,
    findings: {
      evidenceAssessments: concept.evidenceAssessments,
      citations: concept.citations,
      issues: concept.issues,
      adjustments: concept.adjustments,
    },
    sources,
    provider,
    model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
  };
}
