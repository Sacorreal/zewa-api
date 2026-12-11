import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { isUniqueViolation } from '../../../shared/database/postgres-errors';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import type { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import type { FineCaseFile } from '../case/fine-case-file';
import { type ConductSelection, factsOf } from '../case/fine-case-facts';
import { FineClassificationService } from '../classification/fine-classification.service';
import {
  FINE_ASSESSMENT_PROCESS_UNIQUE,
  FineAssessment,
} from '../entities/fine-assessment.entity';
import {
  type FineAssessmentView,
  toAssessmentView,
} from '../fine-assessment.views';
import { FineProcesses } from '../fine-processes';
import type { FineCalculation } from '../rules/fine-calculator';
import { FineSanctionKind } from '../rules/fine-rule';
import {
  type FineAssessmentOutcome,
  type FineAssessmentRequest,
  FineAssessor,
} from './fine-assessor';

const ALREADY_ASSESSED = 'La multa de este proceso ya fue tasada.';

/**
 * Tasación de un proceso: vista previa (sin guardar) y fijación del valor en
 * el expediente. La fijan los flujos en el acto que corresponda (en IPA, al
 * confirmar el listado), dentro de su propia transacción.
 */
@Injectable()
export class FineAssessmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly processes: FineProcesses,
    private readonly classifications: FineClassificationService,
    private readonly assessor: FineAssessor,
    private readonly audit: AuditService,
    @InjectRepository(FineAssessment)
    private readonly assessments: Repository<FineAssessment>,
  ) {}

  async view(
    tenantId: string,
    processId: string,
  ): Promise<FineAssessmentView | null> {
    await this.processes.findOrFail(tenantId, processId);
    const assessment = await this.assessments.findOneBy({
      tenantId,
      sanctionProcessId: processId,
    });
    return assessment ? toAssessmentView(assessment) : null;
  }

  /** Cálculo con los datos de hoy, sin guardar nada. */
  async preview(
    tenantId: string,
    processId: string,
    manager?: EntityManager,
  ): Promise<FineAssessmentOutcome> {
    const process = await this.processes.findOrFail(
      tenantId,
      processId,
      manager,
    );
    return this.assessProcess(tenantId, process, manager);
  }

  /**
   * Fija la sanción en el expediente (una sola vez): la multa en pesos o la
   * medida no pecuniaria del escalón aplicado. `actor = null` si la fija el
   * sistema. 409 si no se puede tasar (falta un dato o no hay regla).
   */
  async fix(
    tenantId: string,
    processId: string,
    actor: AuditActor | null,
    manager?: EntityManager,
  ): Promise<FineAssessmentView> {
    const work = (transaction: EntityManager) =>
      this.fixWithin(transaction, tenantId, processId, actor);
    try {
      return manager
        ? await work(manager)
        : await this.dataSource.transaction(work);
    } catch (error) {
      if (isUniqueViolation(error, FINE_ASSESSMENT_PROCESS_UNIQUE)) {
        throw new ConflictException(ALREADY_ASSESSED);
      }
      throw error;
    }
  }

  private async fixWithin(
    manager: EntityManager,
    tenantId: string,
    processId: string,
    actor: AuditActor | null,
  ): Promise<FineAssessmentView> {
    const process = await this.processes.findOrFail(
      tenantId,
      processId,
      manager,
    );
    const repository = manager.getRepository(FineAssessment);
    if (await repository.existsBy({ tenantId, sanctionProcessId: processId })) {
      throw new ConflictException(ALREADY_ASSESSED);
    }
    const outcome = await this.assessProcess(tenantId, process, manager);
    const { calculation, rule, schedule } = outcome;
    if (calculation.kind === 'BLOCKED' || !rule) {
      const missing = calculation.kind === 'BLOCKED' ? calculation.missing : [];
      throw new ConflictException(
        `No se puede tasar la multa: ${missing.join(' ')}`,
      );
    }

    const sanction = fixedSanctionOf(calculation);
    const saved = await repository.save(
      repository.create({
        tenantId,
        sanctionProcessId: processId,
        scheduleId: schedule?.id ?? null,
        rule,
        ...sanction,
        conduct: rule.conduct?.name ?? null,
        assessedById: actor?.actorUserId ?? null,
      }),
    );
    await this.audit.record(
      {
        actorUserId: actor?.actorUserId ?? null,
        tenantId,
        action: AuditAction.FineAssessed,
        entityType: AuditEntityType.FineAssessment,
        entityId: saved.id,
        newValues: {
          sanctionProcessId: processId,
          scheduleId: saved.scheduleId,
          ruleKey: rule.key,
          ruleSource: outcome.ruleSource,
          sanctionKind: saved.sanctionKind,
          amount: saved.amount,
          measure: saved.measure?.description ?? null,
          occurrence: sanction.breakdown.occurrence,
          appliedCap:
            'appliedCap' in sanction.breakdown
              ? sanction.breakdown.appliedCap
              : null,
        },
        meta: actor?.meta,
      },
      manager,
    );
    return toAssessmentView(saved);
  }

  private async assessProcess(
    tenantId: string,
    process: SanctionProcess,
    manager?: EntityManager,
  ): Promise<FineAssessmentOutcome> {
    const caseFile = await this.processes.caseFileOf(
      tenantId,
      process,
      manager,
    );
    const confirmation = await this.classifications.confirmationOf(
      tenantId,
      process.id,
      manager,
    );
    return this.assessor.assess(
      tenantId,
      requestOf(caseFile, confirmation),
      manager,
    );
  }
}

/** Columnas de la sanción fijada: la multa con su valor o la medida sin él. */
function fixedSanctionOf(
  calculation: Exclude<FineCalculation, { kind: 'BLOCKED' }>,
): Pick<
  FineAssessment,
  'sanctionKind' | 'breakdown' | 'amount' | 'equivalence' | 'basis' | 'measure'
> {
  if (calculation.kind === 'ASSESSED') {
    const { breakdown } = calculation;
    return {
      sanctionKind: FineSanctionKind.Pecuniary,
      breakdown,
      amount: breakdown.amount,
      equivalence: breakdown.equivalence,
      basis: breakdown.basis,
      measure: null,
    };
  }
  const { ruleKey, measure, occurrence, precedents, basis } = calculation;
  return {
    sanctionKind: FineSanctionKind.NonPecuniary,
    breakdown: { ruleKey, measure, occurrence, precedents, basis },
    amount: null,
    equivalence: null,
    basis: calculation.basis,
    measure: calculation.measure,
  };
}

function requestOf(
  caseFile: FineCaseFile,
  confirmation: (ConductSelection & { scheduleId: string }) | null,
): FineAssessmentRequest {
  return {
    facts: factsOf(caseFile, confirmation),
    assemblyId: caseFile.assemblyId,
    fallbackRule: caseFile.fallbackRule,
    scheduleId: confirmation?.scheduleId ?? null,
  };
}
