import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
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
import {
  deliveredSources,
  isNormative,
  type LabeledSource,
  type VerifiedCitation,
} from '../../ai-context/agent-kit/labeled-sources';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import type { AuditValues } from '../../audit/entities/audit-log.entity';
import type {
  ConfirmFineScheduleDto,
  FineCitationDto,
  FineConciliationDto,
  FineRuleDto,
  FineStepDto,
} from '../dto/fine-assessment.dto';
import {
  FINE_PROPOSAL_RUNNING_ASSEMBLY_UNIQUE,
  FINE_PROPOSAL_RUNNING_TENANT_UNIQUE,
  FineScheduleProposal,
} from '../entities/fine-schedule-proposal.entity';
import {
  FINE_SCHEDULE_ASSEMBLY_VERSION_UNIQUE,
  FINE_SCHEDULE_TENANT_VERSION_UNIQUE,
  FineSchedule,
} from '../entities/fine-schedule.entity';
import {
  backgroundActor,
  completedRunValues,
  failStaleRuns,
  finishRun,
} from '../fine-agent-runs';
import {
  type FineProposalView,
  type FineScheduleView,
  toProposalView,
  toScheduleView,
} from '../fine-assessment.views';
import type { FineConciliation, FineRule, FineStep } from '../rules/fine-rule';
import {
  conciliationRequiredRules,
  type FineScheduleScope,
  legalCapWarnings,
  validateRuleSet,
} from '../rules/fine-rule-set';
import { ConciliationStage } from './conciliation-stage';
import { conciliationDeviations } from './conciliation-deviations';
import {
  type ScheduleProposalResult,
  FineScheduleAgent,
} from './fine-schedule.agent';
import {
  FineScheduleQueryService,
  fingerprintsOf,
} from './fine-schedule-query.service';

const PROPOSAL_RUNNING =
  'Ya hay una propuesta de tabla de tasación en curso para este alcance.';
const VERSION_RACE =
  'Otra versión de la tabla se confirmó al mismo tiempo. Vuelve a intentarlo.';

const scopeOf = (assemblyId: string | null): FineScheduleScope =>
  assemblyId ? 'ASSEMBLY' : 'TENANT';

const trimmed = (value: string | null | undefined): string | null =>
  value?.trim() || null;

/**
 * Tabla de tasación: el agente propone (fuera de la petición HTTP) y el
 * administrador confirma versiones inmutables. Con ellas tasa el sistema.
 */
@Injectable()
export class FineScheduleService {
  private readonly logger = new Logger(FineScheduleService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: FineScheduleQueryService,
    private readonly agent: FineScheduleAgent,
    private readonly audit: AuditService,
    private readonly eventBus: EventBusService,
    private readonly conciliationStage: ConciliationStage,
    @Inject(LLM_OPTIONS) private readonly llm: LlmOptions,
  ) {}

  /** Reserva la propuesta (`RUNNING`) y pone a trabajar al agente. */
  async requestProposal(
    tenantId: string,
    assemblyId: string | null,
    actor: AuditActor,
  ): Promise<FineProposalView> {
    if (!this.llm.provider) {
      throw new ServiceUnavailableException(new LlmUnavailableError().message);
    }
    await this.queries.assertScope(tenantId, assemblyId);

    let proposal: FineScheduleProposal;
    try {
      proposal = await this.dataSource.transaction(async (manager) => {
        await failStaleRuns(manager, FineScheduleProposal, {
          tenantId,
          assemblyId: assemblyId ?? IsNull(),
        });
        const repository = manager.getRepository(FineScheduleProposal);
        const created = await repository.save(
          repository.create({
            tenantId,
            assemblyId,
            status: AgentRunStatus.Running,
            requestedById: actor.actorUserId,
          }),
        );
        await this.recordProposal(manager, actor, created, {
          action: AuditAction.FineScheduleProposalRequested,
          newValues: { assemblyId, provider: this.llm.provider },
        });
        return created;
      });
    } catch (error) {
      if (
        isUniqueViolation(error, FINE_PROPOSAL_RUNNING_TENANT_UNIQUE) ||
        isUniqueViolation(error, FINE_PROPOSAL_RUNNING_ASSEMBLY_UNIQUE)
      ) {
        throw new ConflictException(PROPOSAL_RUNNING);
      }
      throw error;
    }

    this.eventBus.emit('fine-schedule-proposal.requested', {
      proposalId: proposal.id,
      tenantId,
    });
    return toProposalView(proposal);
  }

  /** Ejecuta el agente; nunca lanza: el resultado o el fallo quedan en la propuesta. */
  async runProposal(tenantId: string, proposalId: string): Promise<void> {
    const proposal = await this.dataSource
      .getRepository(FineScheduleProposal)
      .findOneBy({ tenantId, id: proposalId });
    if (proposal?.status !== AgentRunStatus.Running) return;

    let result: ScheduleProposalResult;
    try {
      result = await this.agent.propose(tenantId, proposal.assemblyId);
    } catch (error) {
      this.logger.error(
        `Falló la propuesta de tabla de tasación ${proposalId}`,
        error instanceof Error ? error.stack : String(error),
      );
      const failureReason = failureReasonOf(error);
      await finishRun(
        this.dataSource,
        FineScheduleProposal,
        proposal,
        { status: AgentRunStatus.Failed, failureReason },
        (manager) =>
          this.recordProposal(
            manager,
            backgroundActor(proposal.requestedById),
            proposal,
            {
              action: AuditAction.FineScheduleProposalFailed,
              newValues: { failureReason },
            },
          ),
      );
      return;
    }

    await finishRun(
      this.dataSource,
      FineScheduleProposal,
      proposal,
      { ...completedRunValues(result), proposal: result.proposal },
      (manager) =>
        this.recordProposal(
          manager,
          backgroundActor(proposal.requestedById),
          proposal,
          {
            action: AuditAction.FineScheduleProposalCompleted,
            newValues: {
              rules: result.proposal.rules.length,
              gaps: result.proposal.gaps.length,
              conflicts: result.proposal.conflicts.length,
              provider: result.provider,
              model: result.model,
              sources: result.sources.length,
            },
          },
        ),
    );
  }

  /** Confirma una versión nueva de la tabla. Las anteriores se conservan. */
  async confirm(
    tenantId: string,
    dto: ConfirmFineScheduleDto,
    actor: AuditActor,
  ): Promise<FineScheduleView> {
    const assemblyId = dto.assemblyId ?? null;
    await this.queries.assertScope(tenantId, assemblyId);
    const proposal = dto.proposalId
      ? await this.completedProposal(tenantId, dto.proposalId, assemblyId)
      : null;

    const errors: string[] = [];
    const rules = dto.rules.map((rule) =>
      toRule(rule, proposal?.sources ?? null, errors),
    );
    errors.push(...validateRuleSet(rules, scopeOf(assemblyId)));
    errors.push(...(await this.conciliationStageErrors(tenantId, rules)));
    const justification = trimmed(dto.justification);
    if (proposal?.proposal?.conflicts.length && !justification) {
      errors.push(
        'La propuesta reportó conflictos entre documentos: explica en la justificación cómo los resolviste.',
      );
    }
    const deviations = proposal?.proposal
      ? conciliationDeviations(rules, proposal.proposal.rules)
      : [];
    if (deviations.length && !justification) {
      errors.push(
        `La exigencia de conciliación previa se aparta de la propuesta del agente en ${deviations.map((key) => `«${key}»`).join(', ')}: explica el cambio en la justificación.`,
      );
    }
    if (errors.length) throw new BadRequestException(errors);

    const sourceFingerprints = proposal?.sources
      ? fingerprintsOf(proposal.sources)
      : await this.queries.currentFingerprints(tenantId, assemblyId);

    try {
      const schedule = await this.dataSource.transaction(async (manager) => {
        const current = await this.queries.current(
          tenantId,
          assemblyId,
          manager,
        );
        const repository = manager.getRepository(FineSchedule);
        const saved = await repository.save(
          repository.create({
            tenantId,
            assemblyId,
            version: (current?.version ?? 0) + 1,
            rules,
            sourceFingerprints,
            proposalId: proposal?.id ?? null,
            justification,
            confirmedById: actor.actorUserId,
          }),
        );
        await this.audit.record(
          {
            actorUserId: actor.actorUserId,
            tenantId,
            action: AuditAction.FineScheduleConfirmed,
            entityType: AuditEntityType.FineSchedule,
            entityId: saved.id,
            newValues: {
              assemblyId,
              version: saved.version,
              proposalId: saved.proposalId,
              rules: rules.map(({ key }) => key),
            },
            meta: actor.meta,
          },
          manager,
        );
        return saved;
      });
      return toScheduleView(schedule, legalCapWarnings(schedule.rules));
    } catch (error) {
      if (
        isUniqueViolation(error, FINE_SCHEDULE_TENANT_VERSION_UNIQUE) ||
        isUniqueViolation(error, FINE_SCHEDULE_ASSEMBLY_VERSION_UNIQUE)
      ) {
        throw new ConflictException(VERSION_RACE);
      }
      throw error;
    }
  }

  /**
   * Coherencia con la configuración del conjunto: una conducta que exige la
   * conciliación previa solo se confirma si la etapa está habilitada.
   */
  private async conciliationStageErrors(
    tenantId: string,
    rules: readonly FineRule[],
  ): Promise<string[]> {
    const requiring = conciliationRequiredRules(rules);
    if (!requiring.length || (await this.conciliationStage.isEnabled(tenantId)))
      return [];
    return [
      `Las conductas ${requiring.map(({ key }) => `«${key}»`).join(', ')} exigen la conciliación previa, pero el conjunto no tiene habilitada la etapa de conciliación ante el comité de convivencia. Habilítala en la configuración de procesos sancionatorios o cambia la exigencia.`,
    ];
  }

  private async completedProposal(
    tenantId: string,
    proposalId: string,
    assemblyId: string | null,
  ): Promise<FineScheduleProposal> {
    const proposal = await this.queries.findProposalOrFail(
      tenantId,
      proposalId,
    );
    if (proposal.status !== AgentRunStatus.Completed) {
      throw new ConflictException(
        'La propuesta aún no está terminada (está en curso o falló).',
      );
    }
    if (proposal.assemblyId !== assemblyId) {
      throw new BadRequestException(
        'La propuesta corresponde a otro alcance (conjunto o asamblea).',
      );
    }
    return proposal;
  }

  private recordProposal(
    manager: EntityManager,
    actor: AuditActor,
    proposal: FineScheduleProposal,
    entry: { action: AuditAction; newValues: AuditValues },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId: proposal.tenantId,
        entityType: AuditEntityType.FineScheduleProposal,
        entityId: proposal.id,
        meta: actor.meta,
        ...entry,
      },
      manager,
    );
  }
}

/**
 * Las citas solo valen si apuntan a un documento normativo que el agente
 * recibió en la propuesta indicada; el nombre se toma de la propuesta, no
 * del cliente.
 */
function resolveCitations(
  citations: readonly FineCitationDto[],
  sources: readonly LabeledSource[] | null,
  context: string,
  errors: string[],
): VerifiedCitation[] {
  if (!citations.length) return [];
  if (!sources) {
    errors.push(
      `${context}: las citas solo se admiten sobre una propuesta del agente (indica la propuesta).`,
    );
    return [];
  }
  const delivered = deliveredSources(sources);
  return citations.flatMap((citation) => {
    const source = delivered.get(citation.documentLabel);
    if (
      !source ||
      !isNormative(source) ||
      source.documentId !== citation.documentId
    ) {
      errors.push(
        `${context}: la cita a «${citation.documentLabel}» no corresponde a un documento normativo de la propuesta.`,
      );
      return [];
    }
    return [
      {
        documentLabel: citation.documentLabel,
        documentId: source.documentId,
        documentName: source.name,
        article: trimmed(citation.article),
        numeral: trimmed(citation.numeral),
        page: trimmed(citation.page),
        excerpt: citation.excerpt.trim(),
      },
    ];
  });
}

function toRule(
  dto: FineRuleDto,
  sources: readonly LabeledSource[] | null,
  errors: string[],
): FineRule {
  const context = `Regla «${dto.key}»`;
  return {
    key: dto.key,
    processType: dto.processType,
    conduct: dto.conduct
      ? {
          name: dto.conduct.name.trim(),
          description: dto.conduct.description.trim(),
        }
      : null,
    sanctionKind: dto.sanctionKind,
    base: dto.base ?? null,
    steps: dto.steps.map((step) => toStep(step, context, errors)),
    recidivism: dto.recidivism
      ? {
          windowMonths: dto.recidivism.windowMonths,
          subject: dto.recidivism.subject,
          scope: dto.recidivism.scope,
        }
      : null,
    modifiers: dto.modifiers.map((modifier) => ({
      key: modifier.key,
      label: modifier.label.trim(),
      kind: modifier.kind,
      percent: modifier.percent,
      citations: resolveCitations(
        modifier.citations,
        sources,
        `${context}, «${modifier.label}»`,
        errors,
      ),
    })),
    cap: dto.cap ? { value: dto.cap.value, unit: dto.cap.unit } : null,
    rounding: dto.rounding
      ? { mode: dto.rounding.mode, multiple: dto.rounding.multiple }
      : null,
    basis: trimmed(dto.basis),
    citations: resolveCitations(dto.citations, sources, context, errors),
    conciliation: dto.conciliation
      ? toConciliation(dto.conciliation, sources, context, errors)
      : null,
    origin: dto.origin,
  };
}

function toStep(
  { fromOccurrence, value, unit, measure }: FineStepDto,
  context: string,
  errors: string[],
): FineStep {
  if (!measure) return { fromOccurrence, value: value!, unit: unit! };
  if (value !== undefined || unit !== undefined) {
    errors.push(
      `${context}: el escalón de la ocurrencia ${fromOccurrence} es en dinero o una medida no pecuniaria, no ambas cosas.`,
    );
  }
  return {
    fromOccurrence,
    measure: {
      description: measure.description.trim(),
      execution: measure.execution,
    },
  };
}

function toConciliation(
  dto: FineConciliationDto,
  sources: readonly LabeledSource[] | null,
  context: string,
  errors: string[],
): FineConciliation {
  return {
    requirement: dto.requirement,
    conditions: {
      onlyWithAffectedParty: dto.conditions.onlyWithAffectedParty,
      upToOccurrence: dto.conditions.upToOccurrence ?? null,
    },
    citations: resolveCitations(
      dto.citations,
      sources,
      `${context}, conciliación previa`,
      errors,
    ),
  };
}
