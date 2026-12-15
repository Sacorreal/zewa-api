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
import type { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { TERMINAL_STATUSES } from '../../sanction-processes/sanction-process-transitions';
import { MembershipsService } from '../../users/memberships.service';
import { FineReferenceValues } from '../assessment/fine-reference-values';
import type { FineCaseFile } from '../case/fine-case-file';
import type { FineReferences } from '../rules/fine-calculator';
import type {
  ClassificationSimulationQueryDto,
  ConfirmFineClassificationDto,
} from '../dto/fine-assessment.dto';
import {
  FINE_CONFIRMATION_PROCESS_UNIQUE,
  FineClassificationConfirmation,
} from '../entities/fine-classification-confirmation.entity';
import {
  FINE_CLASSIFICATION_RUNNING_UNIQUE,
  FineClassification,
} from '../entities/fine-classification.entity';
import type { FineSchedule } from '../entities/fine-schedule.entity';
import type { ConciliationDecision } from '../rules/fine-conciliation';
import type { FineRule } from '../rules/fine-rule';
import { type FineSuggestion, suggestAmounts } from './fine-suggestions';
import { type ConductEvaluation, evaluateConduct } from './conduct-evaluation';
import {
  backgroundActor,
  completedRunValues,
  failStaleRuns,
  finishRun,
} from '../fine-agent-runs';
import {
  type ClassificationOptionsView,
  type FineClassificationSummaryView,
  type FineClassificationView,
  type FineConfirmationView,
  toClassificationSummaryView,
  toClassificationView,
  toConductView,
  toConfirmationView,
} from '../fine-assessment.views';
import { FineProcesses } from '../fine-processes';
import {
  coexistenceCatalog,
  FineScheduleQueryService,
} from '../schedule/fine-schedule-query.service';
import {
  type FineClassificationRun,
  FineClassificationAgent,
} from './fine-classification.agent';
import { ClassificationOutcome } from './fine-classification-result';

export const FINE_CLASSIFICATION_NOT_FOUND = 'La clasificación no existe.';
const ALREADY_CONFIRMED = 'El Consejo ya confirmó la conducta de este proceso.';
const NO_SCHEDULE =
  'El conjunto no tiene una tabla de tasación confirmada con conductas de convivencia.';
const CLOSED_PROCESS = 'El proceso está cerrado o anulado: ya no se clasifica.';

/** Lo que confirmó el Consejo, con lo que el flujo necesita para seguir (auto de apertura, conciliación). */
export interface ConfirmedClassification {
  confirmation: FineClassificationConfirmation;
  schedule: FineSchedule;
  rule: FineRule;
  caseFile: FineCaseFile;
  conciliation: ConciliationDecision;
}

/** Regla de la conducta elegida; 400 si no es del catálogo o un modificador no es suyo. */
function conductOf(
  schedule: FineSchedule,
  conductKey: string,
  modifierKeys: readonly string[],
): FineRule {
  const rule = coexistenceCatalog(schedule).find(
    ({ key }) => key === conductKey,
  );
  if (!rule) {
    throw new BadRequestException(
      `La conducta «${conductKey}» no está en la versión ${schedule.version} de la tabla.`,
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
  return rule;
}

/** 409 si el proceso ya terminó (p. ej. ANULADO): no se clasifica ni se confirma. */
function assertOpen(process: SanctionProcess): void {
  if (TERMINAL_STATUSES.includes(process.status)) {
    throw new ConflictException(CLOSED_PROCESS);
  }
}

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
    private readonly memberships: MembershipsService,
    private readonly references: FineReferenceValues,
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
    assertOpen(process);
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
      suggestions = suggestAmounts(
        result.classification,
        catalog,
        caseFile,
        await this.references.current(),
      );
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

    const finished = await finishRun(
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
    if (finished) {
      this.eventBus.emit('fine-classification.completed', {
        classificationId,
        tenantId,
        processId: classification.sanctionProcessId,
        outcome: result.classification.outcome,
      });
    }
  }

  /**
   * Lo que confirma el Consejo; queda fijado para la tasación del proceso,
   * con la decisión de conciliación tomada con la regla de la conducta
   * (CA-24). Corre en la transacción del flujo, que cambia el estado.
   */
  async confirm(
    manager: EntityManager,
    tenantId: string,
    processId: string,
    dto: ConfirmFineClassificationDto,
    actor: AuditActor,
  ): Promise<ConfirmedClassification> {
    const process = await this.processes.findCoexistenceOrFail(
      tenantId,
      processId,
      manager,
    );
    assertOpen(process);
    const proposed = dto.classificationId
      ? await this.completedClassification(
          tenantId,
          processId,
          dto.classificationId,
          manager,
        )
      : null;
    const schedule = await this.scheduleOf(tenantId, proposed, manager);
    const modifierKeys = [...new Set(dto.modifierKeys)];
    const rule = conductOf(schedule, dto.conductKey, modifierKeys);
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
    if (await this.isConfirmed(tenantId, processId, manager)) {
      throw new ConflictException(ALREADY_CONFIRMED);
    }

    const caseFile = await this.processes.caseFileOf(
      tenantId,
      process,
      manager,
    );
    const { conciliation } = evaluateConduct(
      rule,
      caseFile,
      modifierKeys,
      await this.references.current(manager),
    );
    const repository = manager.getRepository(FineClassificationConfirmation);
    let confirmation: FineClassificationConfirmation;
    try {
      confirmation = await repository.save(
        repository.create({
          tenantId,
          sanctionProcessId: processId,
          classificationId: proposed?.id ?? null,
          scheduleId: schedule.id,
          conductKey: dto.conductKey,
          modifierKeys,
          justification,
          conciliation,
          confirmedById: actor.actorUserId,
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error, FINE_CONFIRMATION_PROCESS_UNIQUE)) {
        throw new ConflictException(ALREADY_CONFIRMED);
      }
      throw error;
    }
    await this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId,
        action: AuditAction.FineClassificationConfirmed,
        entityType: AuditEntityType.FineClassification,
        entityId: proposed?.id ?? confirmation.id,
        newValues: {
          sanctionProcessId: processId,
          confirmationId: confirmation.id,
          conductKey: dto.conductKey,
          modifierKeys,
          proposedConductKey: result?.conductKey ?? null,
          deviates,
          conciliationRequired: conciliation.required,
        },
        meta: actor.meta,
      },
      manager,
    );
    return { confirmation, schedule, rule, caseFile, conciliation };
  }

  /**
   * Catálogo de conductas con el que se confirma (la versión de la propuesta
   * o la vigente) y, por cada una, el valor y la conciliación que resultarían.
   */
  async options(
    tenantId: string,
    processId: string,
    classificationId: string | undefined,
  ): Promise<ClassificationOptionsView> {
    const { schedule, caseFile, references } = await this.confirmationContext(
      tenantId,
      processId,
      classificationId,
    );
    return {
      scheduleId: schedule.id,
      version: schedule.version,
      conducts: coexistenceCatalog(schedule).map((rule) =>
        toConductView(rule, evaluateConduct(rule, caseFile, [], references)),
      ),
    };
  }

  /** Valor y conciliación de la combinación elegida, sin guardar nada. */
  async simulate(
    tenantId: string,
    processId: string,
    {
      classificationId,
      conductKey,
      modifierKeys = [],
    }: ClassificationSimulationQueryDto,
  ): Promise<ConductEvaluation> {
    const { schedule, caseFile, references } = await this.confirmationContext(
      tenantId,
      processId,
      classificationId,
    );
    const keys = [...new Set(modifierKeys)];
    return evaluateConduct(
      conductOf(schedule, conductKey, keys),
      caseFile,
      keys,
      references,
    );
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
    return confirmation ? this.confirmationView(confirmation) : null;
  }

  async confirmationView(
    confirmation: FineClassificationConfirmation,
  ): Promise<FineConfirmationView> {
    const { tenantId, scheduleId, conductKey, confirmedById } = confirmation;
    const [names, schedule] = await Promise.all([
      this.memberships.displayNamesOf(tenantId, [confirmedById]),
      this.schedules.findOrFail(tenantId, scheduleId),
    ]);
    return toConfirmationView(
      confirmation,
      schedule.rules.find(({ key }) => key === conductKey) ?? null,
      names.get(confirmedById) ?? null,
    );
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
    manager?: EntityManager,
  ): Promise<FineClassification> {
    const repository =
      manager?.getRepository(FineClassification) ?? this.classifications;
    const classification = await repository.findOneBy({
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
    manager?: EntityManager,
  ): Promise<FineClassification> {
    const classification = await this.findOrFail(
      tenantId,
      processId,
      classificationId,
      manager,
    );
    if (classification.status !== AgentRunStatus.Completed) {
      throw new ConflictException(
        'La clasificación aún no está terminada (está en curso o falló).',
      );
    }
    return classification;
  }

  /** Versión de la tabla de la propuesta o, sin ella, la vigente (409 si no hay). */
  private async scheduleOf(
    tenantId: string,
    proposed: FineClassification | null,
    manager?: EntityManager,
  ): Promise<FineSchedule> {
    const schedule = proposed
      ? await this.schedules.findOrFail(tenantId, proposed.scheduleId, manager)
      : await this.schedules.current(tenantId, null, manager);
    if (!schedule || !coexistenceCatalog(schedule).length) {
      throw new ConflictException(NO_SCHEDULE);
    }
    return schedule;
  }

  private async confirmationContext(
    tenantId: string,
    processId: string,
    classificationId: string | undefined,
  ): Promise<{
    schedule: FineSchedule;
    caseFile: FineCaseFile;
    references: FineReferences;
  }> {
    const process = await this.processes.findCoexistenceOrFail(
      tenantId,
      processId,
    );
    const proposed = classificationId
      ? await this.completedClassification(
          tenantId,
          processId,
          classificationId,
        )
      : null;
    const [schedule, caseFile, references] = await Promise.all([
      this.scheduleOf(tenantId, proposed),
      this.processes.caseFileOf(tenantId, process),
      this.references.current(),
    ]);
    return { schedule, caseFile, references };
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
