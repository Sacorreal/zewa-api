import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import { SANCTION_PROCESS_NOT_FOUND } from '../sanction-processes/sanction-processes-query.service';
import {
  type DefenseAnalysisSummaryView,
  type DefenseAnalysisView,
  type DefenseDecisionView,
  toAnalysisView,
  toDecisionView,
  toSummaryView,
} from './defense-analysis.views';
import { DefenseAnalysisRevision } from './entities/defense-analysis-revision.entity';
import { DefenseAnalysis } from './entities/defense-analysis.entity';
import { type DefenseStage, decisionStageOf } from './defense-stage';
import { DefenseDecision } from './entities/defense-decision.entity';

export const DEFENSE_ANALYSIS_NOT_FOUND = 'El análisis de descargos no existe.';

/** Lecturas del análisis de descargos, siempre acotadas al conjunto y al proceso. */
@Injectable()
export class DefenseAnalysisQueryService {
  constructor(
    @InjectRepository(SanctionProcess)
    private readonly processes: Repository<SanctionProcess>,
    @InjectRepository(DefenseAnalysis)
    private readonly analyses: Repository<DefenseAnalysis>,
    @InjectRepository(DefenseAnalysisRevision)
    private readonly revisions: Repository<DefenseAnalysisRevision>,
    @InjectRepository(DefenseDecision)
    private readonly decisions: Repository<DefenseDecision>,
  ) {}

  async list(
    tenantId: string,
    processId: string,
  ): Promise<DefenseAnalysisSummaryView[]> {
    await this.findProcessOrFail(tenantId, processId);
    const analyses = await this.analyses.find({
      where: { tenantId, sanctionProcessId: processId },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    return analyses.map(toSummaryView);
  }

  async view(
    tenantId: string,
    processId: string,
    analysisId: string,
  ): Promise<DefenseAnalysisView> {
    const analysis = await this.findOrFail(tenantId, processId, analysisId);
    return toAnalysisView(analysis, await this.revisionsOf(analysis));
  }

  /** Decisiones del Consejo en orden cronológico (una por etapa). */
  async decisionsOf(
    tenantId: string,
    processId: string,
  ): Promise<DefenseDecisionView[]> {
    await this.findProcessOrFail(tenantId, processId);
    const decisions = await this.decisions.find({
      where: { tenantId, sanctionProcessId: processId },
      order: { decidedAt: 'ASC', id: 'ASC' },
    });
    return decisions.map(toDecisionView);
  }

  /** Proceso del conjunto o 404 (nunca revela procesos de otro conjunto). */
  async findProcessOrFail(
    tenantId: string,
    processId: string,
    manager?: EntityManager,
  ): Promise<SanctionProcess> {
    const repository =
      manager?.getRepository(SanctionProcess) ?? this.processes;
    const process = await repository.findOne({
      where: { tenantId, id: processId },
      relations: { property: true },
    });
    if (!process) throw new NotFoundException(SANCTION_PROCESS_NOT_FOUND);
    return process;
  }

  async findOrFail(
    tenantId: string,
    processId: string,
    analysisId: string,
    manager?: EntityManager,
  ): Promise<DefenseAnalysis> {
    const repository = manager?.getRepository(DefenseAnalysis) ?? this.analyses;
    const analysis = await repository.findOneBy({
      tenantId,
      sanctionProcessId: processId,
      id: analysisId,
    });
    if (!analysis) throw new NotFoundException(DEFENSE_ANALYSIS_NOT_FOUND);
    return analysis;
  }

  /** Ediciones en orden cronológico. */
  revisionsOf(
    analysis: DefenseAnalysis,
    manager?: EntityManager,
  ): Promise<DefenseAnalysisRevision[]> {
    const repository =
      manager?.getRepository(DefenseAnalysisRevision) ?? this.revisions;
    return repository.find({
      where: { tenantId: analysis.tenantId, analysisId: analysis.id },
      relations: { editedBy: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  /** ¿Ya decidió el Consejo sobre el escrito de esa etapa? */
  hasDecision(
    tenantId: string,
    processId: string,
    stage: DefenseStage,
    manager?: EntityManager,
  ): Promise<boolean> {
    const repository =
      manager?.getRepository(DefenseDecision) ?? this.decisions;
    return repository.existsBy({
      tenantId,
      sanctionProcessId: processId,
      stage: decisionStageOf(stage),
    });
  }
}
