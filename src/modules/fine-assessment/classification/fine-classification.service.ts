import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import {
  LLM_OPTIONS,
  type LlmOptions,
  LlmUnavailableError,
} from '../../../shared/ai';
import { isUniqueViolation } from '../../../shared/database/postgres-errors';
import { EventBusService } from '../../../shared/events';
import {
  AgentRunStatus,
  failureReasonOf,
} from '../../ai-context/agent-kit/agent-run';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import type { AuditValues } from '../../audit/entities/audit-log.entity';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { ConfirmFineClassificationDto } from '../dto/fine-assessment.dto';
import {
  FINE_CONFIRMATION_PROCESS_UNIQUE,
  FineClassificationConfirmation,
} from '../entities/fine-classification-confirmation.entity';
import {
  FINE_CLASSIFICATION_RUNNING_UNIQUE,
  FineClassification,
} from '../entities/fine-classification.entity';
import type { FineSchedule } from '../entities/fine-schedule.entity';
import { type FineSuggestion, suggestAmounts } from './fine-suggestions';
import {
  backgroundActor,
  completedRunValues,
  failStaleRuns,
  finishRun,
} from '../fine-agent-runs';
import {
  type FineClassificationSummaryView,
  type FineClassificationView,
  type FineConfirmationView,
  toClassificationSummaryView,
  toClassificationView,
  toConfirmationView,
} from '../fine-assessment.views';
import { FineProcesses } from '../fine-processes';
import type { FineRule } from '../rules/fine-rule';
import { FineScheduleQueryService } from '../schedule/fine-schedule-query.service';
import {
  type FineClassificationRun,
  FineClassificationAgent,
} from './fine-classification.agent';
import { ClassificationOutcome } from './fine-classification-result';

export const FINE_CLASSIFICATION_NOT_FOUND = 'La clasificación no existe.';
const ALREADY_CONFIRMED = 'El Consejo ya confirmó la conducta de este proceso.';
const NO_SCHEDULE =
  'El conjunto no tiene una tabla de tasación confirmada con conductas de convivencia.';

/** Catálogo de conductas de convivencia de una versión de la tabla. */
export const coexistenceCatalog = (schedule: FineSchedule): FineRule[] =>
  schedule.rules.filter(
    ({ processType }) => processType === SanctionProcessType.Coexistence,
  );

const sameKeys = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((key) => b.includes(key));

/**
 * Clasificación PSC: el agente propone la conducta y las circunstancias que
 * acreditan las pruebas; el Consejo la confirma o la cambia con justificación.
 */
@Injectable()
export class FineClassificationService {
  private readonly logger = new Logger(FineClassificationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly processes: FineProcesses,
    private readonly schedules: FineScheduleQueryService,
    private readonly agent: FineClassificationAgent,
    private readonly audit: AuditService,
    private readonly eventBus: EventBusService,
    @Inject(LLM_OPTIONS) private readonly llm: LlmOptions,
    @InjectRepository(FineClassification)
    private readonly classifications: Repository<FineClassification>,
    @InjectRepository(FineClassificationConfirmation)
    private readonly confirmations: Repository<FineClassificationConfirmation>,
  ) {}

  async request(
    tenantId: string,
    processId: string,
    actor: AuditActor,
  ): Promise<FineClassificationView> {
    if (!this.llm.provider) {
      throw new ServiceUnavailableException(new LlmUnavailableError().message);
    }
    const process = await this.processes.findCoexistenceOrFail(
      tenantId,
      processId,
    );
    await this.processes.caseFileOf(tenantId, process);
    const schedule = await this.schedules.current(tenantId, null);
    if (!schedule || !coexistenceCatalog(schedule).length) {
      throw new ConflictException(NO_SCHEDULE);
    }

    let classification: FineClassification;
    try {
      classification = await this.dataSource.transaction(async (manager) => {
        if (await this.isConfirmed(tenantId, processId, manager)) {
          throw new ConflictException(ALREADY_CONFIRMED);
        }
        await failStaleRuns(manager, FineClassification, {
          tenantId,
          sanctionProcessId: processId,
        });
        const repository = manager.getRepository(FineClassification);
        const created = await repository.save(
          repository.create({
            tenantId,
            sanctionProcessId: processId,
            scheduleId: schedule.id,
            status: AgentRunStatus.Running,
            requestedById: actor.actorUserId,
          }),
        );
        await this.record(manager, actor, created, {
          action: AuditAction.FineClassificationRequested,
          newValues: {
            sanctionProcessId: processId,
            scheduleId: schedule.id,
            provider: this.llm.provider,
          },
        });
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error, FINE_CLASSIFICATION_RUNNING_UNIQUE)) {
        throw new ConflictException(
          'Ya hay una clasificación en curso para este proceso.',
        );
      }
      throw error;
    }

    this.eventBus.emit('fine-classification.requested', {
      classificationId: classification.id,
      tenantId,
    });
    return toClassificationView(classification);
  }

  /** Ejecuta el agente; nunca lanza: el resultado o el fallo quedan en la clasificación. */
  async run(tenantId: string, classificationId: string): Promise<void> {
    const classification = await this.classifications.findOneBy({
      tenantId,
      id: classificationId,
    });
    if (classification?.status !== AgentRunStatus.Running) return;
    const actor = backgroundActor(classification.requestedById);

    let result: FineClassificationRun;
    let suggestions: FineSuggestion[];
    try {
      const process = await this.processes.findCoexistenceOrFail(
        tenantId,
        classification.sanctionProcessId,
      );
      const caseFile = await this.processes.caseFileOf(tenantId, process);
      const schedule = await this.schedules.findOrFail(
        tenantId,
        classification.scheduleId,
      );
      const catalog = coexistenceCatalog(schedule);
      result = await this.agent.classify(tenantId, caseFile, catalog);
      suggestions = suggestAmounts(result.classification, catalog, caseFile);
    } catch (error) {
      this.logger.error(
        `Falló la clasificación ${classificationId}`,
        error instanceof Error ? error.stack : String(error),
      );
      const failureReason = failureReasonOf(error);
      await finishRun(
        this.dataSource,
        FineClassification,
        classification,
        { status: AgentRunStatus.Failed, failureReason },
        (manager) =>
          this.record(manager, actor, classification, {
            action: AuditAction.FineClassificationFailed,
            newValues: { failureReason },
          }),
      );
      return;
    }

    await finishRun(
      this.dataSource,
      FineClassification,
      classification,
      {
        ...completedRunValues(result),
        result: { ...result.classification, suggestions },
      },
      (manager) =>
        this.record(manager, actor, classification, {
          action: AuditAction.FineClassificationCompleted,
          newValues: {
            outcome: result.classification.outcome,
            conductKey: result.classification.conductKey,
            suggestedAmounts: suggestedAmountsOf(suggestions),
            provider: result.provider,
            model: result.model,
            sources: result.sources.length,
          },
        }),
    );
  }

  /** Lo que confirma el Consejo; queda fijado para la tasación del proceso. */
  async confirm(
    tenantId: string,
    processId: string,
    dto: ConfirmFineClassificationDto,
    actor: AuditActor,
  ): Promise<FineConfirmationView> {
    await this.processes.findCoexistenceOrFail(tenantId, processId);
    const proposed = dto.classificationId
      ? await this.completedClassification(
          tenantId,
          processId,
          dto.classificationId,
        )
      : null;
    const schedule = proposed
      ? await this.schedules.findOrFail(tenantId, proposed.scheduleId)
      : await this.schedules.current(tenantId, null);
    if (!schedule) throw new ConflictException(NO_SCHEDULE);

    const modifierKeys = [...new Set(dto.modifierKeys)];
    const rule = coexistenceCatalog(schedule).find(
      ({ key }) => key === dto.conductKey,
    );
    if (!rule) {
      throw new BadRequestException(
        `La conducta «${dto.conductKey}» no está en la versión ${schedule.version} de la tabla.`,
      );
    }
    const unknown = modifierKeys.filter(
      (key) => !rule.modifiers.some((modifier) => modifier.key === key),
    );
    if (unknown.length) {
      throw new BadRequestException(
        `Agravantes o atenuantes que no son de la conducta: ${unknown.join(', ')}.`,
      );
    }
    const result = proposed?.result;
    const deviates =
      !result ||
      result.outcome !== ClassificationOutcome.Classified ||
      result.conductKey !== dto.conductKey ||
      !sameKeys(
        modifierKeys,
        result.modifiers.map(({ key }) => key),
      );
    const justification = dto.justification?.trim() || null;
    if (deviates && !justification) {
      throw new BadRequestException(
        'Explica en la justificación por qué la clasificación se aparta de la propuesta del agente (o por qué se hace sin ella).',
      );
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(
          FineClassificationConfirmation,
        );
        const saved = await repository.save(
          repository.create({
            tenantId,
            sanctionProcessId: processId,
            classificationId: proposed?.id ?? null,
            scheduleId: schedule.id,
            conductKey: dto.conductKey,
            modifierKeys,
            justification,
            confirmedById: actor.actorUserId,
          }),
        );
        await this.audit.record(
          {
            actorUserId: actor.actorUserId,
            tenantId,
            action: AuditAction.FineClassificationConfirmed,
            entityType: AuditEntityType.FineClassification,
            entityId: proposed?.id ?? saved.id,
            newValues: {
              sanctionProcessId: processId,
              confirmationId: saved.id,
              conductKey: dto.conductKey,
              modifierKeys,
              proposedConductKey: result?.conductKey ?? null,
              deviates,
            },
            meta: actor.meta,
          },
          manager,
        );
        return toConfirmationView(saved);
      });
    } catch (error) {
      if (isUniqueViolation(error, FINE_CONFIRMATION_PROCESS_UNIQUE)) {
        throw new ConflictException(ALREADY_CONFIRMED);
      }
      throw error;
    }
  }

  async list(
    tenantId: string,
    processId: string,
  ): Promise<FineClassificationSummaryView[]> {
    await this.processes.findOrFail(tenantId, processId);
    const classifications = await this.classifications.find({
      where: { tenantId, sanctionProcessId: processId },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    return classifications.map(toClassificationSummaryView);
  }

  async view(
    tenantId: string,
    processId: string,
    classificationId: string,
  ): Promise<FineClassificationView> {
    return toClassificationView(
      await this.findOrFail(tenantId, processId, classificationId),
    );
  }

  async confirmation(
    tenantId: string,
    processId: string,
  ): Promise<FineConfirmationView | null> {
    await this.processes.findOrFail(tenantId, processId);
    const confirmation = await this.confirmationOf(tenantId, processId);
    return confirmation ? toConfirmationView(confirmation) : null;
  }

  confirmationOf(
    tenantId: string,
    processId: string,
    manager?: EntityManager,
  ): Promise<FineClassificationConfirmation | null> {
    const repository =
      manager?.getRepository(FineClassificationConfirmation) ??
      this.confirmations;
    return repository.findOneBy({ tenantId, sanctionProcessId: processId });
  }

  private async isConfirmed(
    tenantId: string,
    processId: string,
    manager: EntityManager,
  ): Promise<boolean> {
    return (await this.confirmationOf(tenantId, processId, manager)) !== null;
  }

  private async findOrFail(
    tenantId: string,
    processId: string,
    classificationId: string,
  ): Promise<FineClassification> {
    const classification = await this.classifications.findOneBy({
      tenantId,
      sanctionProcessId: processId,
      id: classificationId,
    });
    if (!classification) {
      throw new NotFoundException(FINE_CLASSIFICATION_NOT_FOUND);
    }
    return classification;
  }

  private async completedClassification(
    tenantId: string,
    processId: string,
    classificationId: string,
  ): Promise<FineClassification> {
    const classification = await this.findOrFail(
      tenantId,
      processId,
      classificationId,
    );
    if (classification.status !== AgentRunStatus.Completed) {
      throw new ConflictException(
        'La clasificación aún no está terminada (está en curso o falló).',
      );
    }
    return classification;
  }

  private record(
    manager: EntityManager,
    actor: AuditActor,
    classification: FineClassification,
    entry: { action: AuditAction; newValues: AuditValues },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId: classification.tenantId,
        entityType: AuditEntityType.FineClassification,
        entityId: classification.id,
        meta: actor.meta,
        ...entry,
      },
      manager,
    );
  }
}

/** Para la auditoría: conducta → valor sugerido (o `null` si no se pudo calcular). */
const suggestedAmountsOf = (suggestions: readonly FineSuggestion[]) =>
  Object.fromEntries(
    suggestions.map(({ conductKey, calculation }) => [
      conductKey,
      calculation.kind === 'ASSESSED' ? calculation.breakdown.amount : null,
    ]),
  );
