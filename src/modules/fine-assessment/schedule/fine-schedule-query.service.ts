import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, IsNull, Repository } from 'typeorm';
import { AgentContextComposer } from '../../ai-context/agent-context/agent-context.composer';
import { ContextLayerScope } from '../../ai-context/agent-context/agent-context.types';
import {
  type LabeledSource,
  SourceRole,
} from '../../ai-context/agent-kit/labeled-sources';
import { ASSEMBLY_CONTEXT_KIND } from '../../assemblies/assembly-context.source';
import { AssembliesQueryService } from '../../assemblies/assemblies-query.service';
import type { AssemblySummaryView } from '../../assemblies/assemblies.views';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { MembershipsService } from '../../users/memberships.service';
import { FineScheduleProposal } from '../entities/fine-schedule-proposal.entity';
import {
  FineSchedule,
  type ScheduleSourceFingerprint,
} from '../entities/fine-schedule.entity';
import {
  type CurrentFineScheduleView,
  type FineProposalSummaryView,
  type FineProposalView,
  type FineScheduleView,
  toProposalSummaryView,
  toProposalView,
  toScheduleView,
} from '../fine-assessment.views';
import type { FineRule } from '../rules/fine-rule';
import { legalCapWarnings } from '../rules/fine-rule-set';
import { ConciliationStage } from './conciliation-stage';

/** Asamblea que puede tener su propia tabla, con la versión vigente si la hay. */
export interface FineScheduleAssemblyScopeView extends AssemblySummaryView {
  currentVersion: number | null;
}

/** Lo que la interfaz necesita para elegir el alcance y avisar antes de confirmar. */
export interface FineScheduleContextView {
  assemblies: FineScheduleAssemblyScopeView[];
  /** Sin la etapa habilitada no se confirman conductas que exigen la conciliación previa. */
  conciliationStageEnabled: boolean;
}

export const FINE_SCHEDULE_NOT_FOUND =
  'La versión de la tabla de tasación no existe.';
export const FINE_PROPOSAL_NOT_FOUND =
  'La propuesta de tabla de tasación no existe.';

/** Solo las normas propias del conjunto y de la asamblea marcan una tabla como desactualizada. */
const TRACKED_ROLES: readonly SourceRole[] = [
  SourceRole.Tenant,
  SourceRole.Assembly,
];

const LAYER_ROLES: Partial<Record<ContextLayerScope, SourceRole>> = {
  [ContextLayerScope.Tenant]: SourceRole.Tenant,
  [ContextLayerScope.Process]: SourceRole.Assembly,
};

const fingerprintKey = ({
  documentId,
  fingerprint,
}: ScheduleSourceFingerprint) => `${documentId}:${fingerprint ?? ''}`;

export const fingerprintsOf = (
  sources: readonly LabeledSource[],
): ScheduleSourceFingerprint[] =>
  sources
    .filter(({ role }) => TRACKED_ROLES.includes(role))
    .map(({ documentId, name, role, fingerprint }) => ({
      documentId,
      name,
      role,
      fingerprint: fingerprint ?? null,
    }));

const sameDocuments = (
  a: readonly ScheduleSourceFingerprint[],
  b: readonly ScheduleSourceFingerprint[],
): boolean => {
  const keys = new Set(a.map(fingerprintKey));
  return (
    a.length === b.length && b.every((entry) => keys.has(fingerprintKey(entry)))
  );
};

/** Lecturas de la tabla de tasación, siempre acotadas al conjunto (y a la asamblea pedida). */
/** Catálogo de conductas de convivencia de una versión de la tabla. */
export const coexistenceCatalog = (schedule: FineSchedule): FineRule[] =>
  schedule.rules.filter(
    ({ processType }) => processType === SanctionProcessType.Coexistence,
  );

@Injectable()
export class FineScheduleQueryService {
  constructor(
    @InjectRepository(FineSchedule)
    private readonly schedules: Repository<FineSchedule>,
    @InjectRepository(FineScheduleProposal)
    private readonly proposals: Repository<FineScheduleProposal>,
    private readonly assemblies: AssembliesQueryService,
    private readonly context: AgentContextComposer,
    private readonly memberships: MembershipsService,
    private readonly conciliationStage: ConciliationStage,
  ) {}

  async contextOf(tenantId: string): Promise<FineScheduleContextView> {
    const [assemblies, versions, conciliationStageEnabled] = await Promise.all([
      this.assemblies.summaries(tenantId),
      this.assemblyVersions(tenantId),
      this.conciliationStage.isEnabled(tenantId),
    ]);
    return {
      assemblies: assemblies.map((assembly) => ({
        ...assembly,
        currentVersion: versions.get(assembly.id) ?? null,
      })),
      conciliationStageEnabled,
    };
  }

  /** Última versión confirmada de cada asamblea que tiene tabla propia. */
  private async assemblyVersions(
    tenantId: string,
  ): Promise<Map<string, number>> {
    const rows = await this.schedules
      .createQueryBuilder('schedule')
      .select('schedule.assemblyId', 'assemblyId')
      .addSelect('MAX(schedule.version)', 'version')
      .where('schedule.tenantId = :tenantId', { tenantId })
      .andWhere('schedule.assemblyId IS NOT NULL')
      .groupBy('schedule.assemblyId')
      .getRawMany<{ assemblyId: string; version: number | string }>();
    return new Map(
      rows.map(({ assemblyId, version }) => [assemblyId, Number(version)]),
    );
  }

  /** Vistas con el nombre de quien confirmó cada versión. */
  async scheduleViews(
    tenantId: string,
    schedules: readonly FineSchedule[],
  ): Promise<FineScheduleView[]> {
    const names = await this.memberships.displayNamesOf(
      tenantId,
      schedules.map(({ confirmedById }) => confirmedById),
    );
    return schedules.map((schedule) =>
      toScheduleView(
        schedule,
        legalCapWarnings(schedule.rules),
        names.get(schedule.confirmedById) ?? null,
      ),
    );
  }

  async scheduleView(
    tenantId: string,
    schedule: FineSchedule,
  ): Promise<FineScheduleView> {
    const [view] = await this.scheduleViews(tenantId, [schedule]);
    return view;
  }

  async proposalViewOf(
    proposal: FineScheduleProposal,
  ): Promise<FineProposalView> {
    const names = await this.memberships.displayNamesOf(proposal.tenantId, [
      proposal.requestedById,
    ]);
    return toProposalView(proposal, names.get(proposal.requestedById) ?? null);
  }

  /** 404 si la asamblea no es del conjunto. */
  async assertScope(
    tenantId: string,
    assemblyId: string | null,
  ): Promise<void> {
    if (assemblyId) await this.assemblies.findOrFail(tenantId, assemblyId);
  }

  /** Última versión confirmada del alcance; `null` si no hay. */
  current(
    tenantId: string,
    assemblyId: string | null,
    manager?: EntityManager,
  ): Promise<FineSchedule | null> {
    const repository = manager?.getRepository(FineSchedule) ?? this.schedules;
    return repository.findOne({
      where: { tenantId, assemblyId: assemblyId ?? IsNull() },
      order: { version: 'DESC' },
    });
  }

  /** Si la tabla vigente del conjunto tiene conductas de convivencia (requisito del PSC). */
  async hasCoexistenceRules(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const schedule = await this.current(tenantId, null, manager);
    return Boolean(schedule && coexistenceCatalog(schedule).length);
  }

  async findOrFail(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<FineSchedule> {
    const repository = manager?.getRepository(FineSchedule) ?? this.schedules;
    const schedule = await repository.findOneBy({ tenantId, id });
    if (!schedule) throw new NotFoundException(FINE_SCHEDULE_NOT_FOUND);
    return schedule;
  }

  async currentView(
    tenantId: string,
    assemblyId: string | null,
  ): Promise<CurrentFineScheduleView | null> {
    await this.assertScope(tenantId, assemblyId);
    const schedule = await this.current(tenantId, assemblyId);
    if (!schedule) return null;
    const current = await this.currentFingerprints(tenantId, assemblyId);
    return {
      ...(await this.scheduleView(tenantId, schedule)),
      outdated: !sameDocuments(schedule.sourceFingerprints, current),
    };
  }

  async versions(
    tenantId: string,
    assemblyId: string | null,
  ): Promise<FineScheduleView[]> {
    await this.assertScope(tenantId, assemblyId);
    const schedules = await this.schedules.find({
      where: { tenantId, assemblyId: assemblyId ?? IsNull() },
      order: { version: 'DESC' },
    });
    return this.scheduleViews(tenantId, schedules);
  }

  async version(tenantId: string, id: string): Promise<FineScheduleView> {
    return this.scheduleView(tenantId, await this.findOrFail(tenantId, id));
  }

  /** Versiones actuales de los documentos que fijan las reglas del alcance. */
  async currentFingerprints(
    tenantId: string,
    assemblyId: string | null,
  ): Promise<ScheduleSourceFingerprint[]> {
    const { layers } = await this.context.compose({
      tenantId,
      process: assemblyId
        ? { kind: ASSEMBLY_CONTEXT_KIND, referenceId: assemblyId }
        : undefined,
    });
    return layers.flatMap(({ scope, documents }) => {
      const role = LAYER_ROLES[scope];
      return role
        ? documents.map(({ id, name, fingerprint }) => ({
            documentId: id,
            name,
            role,
            fingerprint: fingerprint ?? null,
          }))
        : [];
    });
  }

  async proposalsOf(
    tenantId: string,
    assemblyId: string | null,
  ): Promise<FineProposalSummaryView[]> {
    await this.assertScope(tenantId, assemblyId);
    const proposals = await this.proposals.find({
      where: { tenantId, assemblyId: assemblyId ?? IsNull() },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    const names = await this.memberships.displayNamesOf(
      tenantId,
      proposals.map(({ requestedById }) => requestedById),
    );
    return proposals.map((proposal) =>
      toProposalSummaryView(
        proposal,
        names.get(proposal.requestedById) ?? null,
      ),
    );
  }

  async proposalView(tenantId: string, id: string): Promise<FineProposalView> {
    return this.proposalViewOf(await this.findProposalOrFail(tenantId, id));
  }

  async findProposalOrFail(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<FineScheduleProposal> {
    const repository =
      manager?.getRepository(FineScheduleProposal) ?? this.proposals;
    const proposal = await repository.findOneBy({ tenantId, id });
    if (!proposal) throw new NotFoundException(FINE_PROPOSAL_NOT_FOUND);
    return proposal;
  }
}
