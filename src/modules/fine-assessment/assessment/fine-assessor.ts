import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { FineSchedule } from '../entities/fine-schedule.entity';
import {
  calculateFine,
  type FineCalculation,
  type FineFacts,
} from '../rules/fine-calculator';
import type { FineRule } from '../rules/fine-rule';
import { FineScheduleQueryService } from '../schedule/fine-schedule-query.service';
import { FineReferenceValues } from './fine-reference-values';

/** Lo que hace falta para tasar, exista o no el expediente (en IPA se tasa antes de abrirlo). */
export interface FineAssessmentRequest {
  facts: FineFacts;
  /** Solo IPA: la asamblea del proceso (su regla prevalece sobre la del conjunto). */
  assemblyId: string | null;
  /** Regla de respaldo del flujo (constante IPA base) cuando no hay tabla confirmada. */
  fallbackRule: FineRule | null;
  /** Solo PSC: versión de la tabla con la que el Consejo confirmó la conducta. */
  scheduleId: string | null;
}

export enum FineRuleSource {
  AssemblySchedule = 'ASSEMBLY_SCHEDULE',
  TenantSchedule = 'TENANT_SCHEDULE',
  Fallback = 'FALLBACK',
}

export interface FineAssessmentOutcome {
  calculation: FineCalculation;
  rule: FineRule | null;
  ruleSource: FineRuleSource | null;
  schedule: { id: string; version: number; assemblyId: string | null } | null;
}

interface ResolvedRule {
  rule: FineRule;
  source: FineRuleSource;
  schedule: FineSchedule | null;
}

const ipaRuleOf = (schedule: FineSchedule | null): FineRule | undefined =>
  schedule?.rules.find(
    ({ processType }) =>
      processType === SanctionProcessType.AssemblyParticipation,
  );

/**
 * Tasación determinista: busca la regla aplicable y calcula. Nunca llama al
 * modelo de lenguaje, así que tasar un listado IPA de cualquier tamaño no
 * genera peticiones al proveedor.
 */
@Injectable()
export class FineAssessor {
  constructor(
    private readonly schedules: FineScheduleQueryService,
    private readonly references: FineReferenceValues,
  ) {}

  async assess(
    tenantId: string,
    request: FineAssessmentRequest,
    manager?: EntityManager,
  ): Promise<FineAssessmentOutcome> {
    const resolved = await this.resolveRule(tenantId, request, manager);
    if ('missing' in resolved) {
      return {
        calculation: { kind: 'BLOCKED', missing: [resolved.missing] },
        rule: null,
        ruleSource: null,
        schedule: null,
      };
    }
    const { rule, source, schedule } = resolved;
    const references = await this.references.current(manager);
    return {
      calculation: calculateFine(rule, request.facts, references),
      rule,
      ruleSource: source,
      schedule: schedule && {
        id: schedule.id,
        version: schedule.version,
        assemblyId: schedule.assemblyId,
      },
    };
  }

  private async resolveRule(
    tenantId: string,
    { facts, assemblyId, fallbackRule, scheduleId }: FineAssessmentRequest,
    manager?: EntityManager,
  ): Promise<ResolvedRule | { missing: string }> {
    if (facts.processType === SanctionProcessType.Coexistence) {
      if (!scheduleId || !facts.conductKey) {
        return {
          missing:
            'El Consejo aún no ha confirmado la conducta del catálogo en la que se clasifica el hecho.',
        };
      }
      const schedule = await this.schedules.findOrFail(
        tenantId,
        scheduleId,
        manager,
      );
      const rule = schedule.rules.find(
        ({ key, processType }) =>
          key === facts.conductKey &&
          processType === SanctionProcessType.Coexistence,
      );
      return rule
        ? { rule, source: FineRuleSource.TenantSchedule, schedule }
        : {
            missing: `La conducta «${facts.conductKey}» no está en la versión ${schedule.version} de la tabla.`,
          };
    }

    if (assemblyId) {
      const schedule = await this.schedules.current(
        tenantId,
        assemblyId,
        manager,
      );
      const rule = ipaRuleOf(schedule);
      if (rule)
        return { rule, source: FineRuleSource.AssemblySchedule, schedule };
    }
    const schedule = await this.schedules.current(tenantId, null, manager);
    const rule = ipaRuleOf(schedule);
    if (rule) return { rule, source: FineRuleSource.TenantSchedule, schedule };
    if (fallbackRule) {
      return {
        rule: fallbackRule,
        source: FineRuleSource.Fallback,
        schedule: null,
      };
    }
    return {
      missing:
        'No hay regla para tasar la inasistencia: el conjunto no tiene tabla de tasación confirmada con regla IPA ni la constante del módulo.',
    };
  }
}
