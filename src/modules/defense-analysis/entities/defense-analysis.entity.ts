import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import type {
  VerifiedCitation,
  VerifiedEvidenceAssessment,
} from '../agent/concept-guards';
import { DefenseOutcome, type DefenseIssue } from '../agent/defense-concept';
import type { DefenseSource } from '../agent/defense-sources';
import { DefenseStage } from '../defense-stage';
import { DefenseAnalysisRevision } from './defense-analysis-revision.entity';

/** `RUNNING` mientras el agente trabaja; los demás estados son definitivos. */
export enum DefenseAnalysisStatus {
  Running = 'RUNNING',
  Completed = 'COMPLETED',
  Failed = 'FAILED',
}

export const DEFENSE_ANALYSIS_RUNNING_UNIQUE = 'UQ_defense_analyses_running';

/** Detalle del concepto verificado (todo lo que no es columna propia). */
export interface DefenseAnalysisFindings {
  evidenceAssessments: VerifiedEvidenceAssessment[];
  citations: VerifiedCitation[];
  issues: DefenseIssue[];
  adjustments: string[];
}

/**
 * Ejecución del agente analista de descargos sobre un proceso. Al terminar
 * es inmutable: el concepto original se conserva aunque se edite después
 * (las ediciones van en `DefenseAnalysisRevision`).
 */
@Entity('defense_analyses')
@Index('IDX_defense_analyses_process', ['tenantId', 'sanctionProcessId'])
@Index(
  DEFENSE_ANALYSIS_RUNNING_UNIQUE,
  ['tenantId', 'sanctionProcessId', 'stage'],
  {
    unique: true,
    where: `"status" = 'RUNNING'`,
  },
)
export class DefenseAnalysis extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_defense_analyses_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_defense_analyses_sanction_process',
  })
  sanctionProcess?: SanctionProcess;

  /** Escrito analizado: descargos o recurso de reposición. */
  @Column({
    type: 'enum',
    enum: DefenseStage,
    enumName: 'defense_stage',
    default: DefenseStage.Defense,
  })
  stage: DefenseStage;

  @Column({
    type: 'enum',
    enum: DefenseAnalysisStatus,
    enumName: 'defense_analysis_status',
    default: DefenseAnalysisStatus.Running,
  })
  status: DefenseAnalysisStatus;

  @Column({
    type: 'enum',
    enum: DefenseOutcome,
    enumName: 'defense_outcome',
    nullable: true,
  })
  outcome: DefenseOutcome | null;

  /** Análisis probatorio para el Consejo. */
  @Column({ type: 'text', nullable: true })
  analysis: string | null;

  /** Comentario tal como lo generó el agente. */
  @Column({ name: 'original_comment', type: 'text', nullable: true })
  originalComment: string | null;

  @Column({ type: 'jsonb', nullable: true })
  findings: DefenseAnalysisFindings | null;

  /** Documentos consultados (o no legibles), con la etiqueta que vio el modelo. */
  @Column({ type: 'jsonb', nullable: true })
  sources: DefenseSource[] | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  provider: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  model: string | null;

  @Column({ name: 'input_tokens', type: 'integer', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'integer', nullable: true })
  outputTokens: number | null;

  @Column({ name: 'failure_reason', type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'requested_by',
    foreignKeyConstraintName: 'FK_defense_analyses_requested_by',
  })
  requestedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @OneToMany(() => DefenseAnalysisRevision, (revision) => revision.analysis)
  revisions?: DefenseAnalysisRevision[];
}
