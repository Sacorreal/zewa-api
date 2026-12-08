import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { CouncilDecisionStage, DefenseDecisionType } from '../defense-stage';
import { DefenseAnalysis } from './defense-analysis.entity';

export { CouncilDecisionStage, DefenseDecisionType };

export const DEFENSE_DECISION_STAGE_UNIQUE =
  'UQ_defense_decisions_process_stage';

export const COUNCIL_MINUTES_MAX_LENGTH = 60;

/**
 * Decisión del Consejo de Administración en una etapa del proceso: una por
 * etapa e inmutable. Guarda el concepto final ([CONCEPTO CONSEJO]) y el acta
 * de la sesión en que se tomó ([NUMERO ACTA CONSEJO], [FECHA SESION CONSEJO]).
 */
@Entity('defense_decisions')
@Unique(DEFENSE_DECISION_STAGE_UNIQUE, [
  'tenantId',
  'sanctionProcessId',
  'stage',
])
export class DefenseDecision extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_defense_decisions_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_defense_decisions_sanction_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({
    type: 'enum',
    enum: CouncilDecisionStage,
    enumName: 'council_decision_stage',
  })
  stage: CouncilDecisionStage;

  /** Análisis del agente en que se apoyó, si se pidió. */
  @Column({ name: 'analysis_id', type: 'uuid', nullable: true })
  analysisId: string | null;

  @ManyToOne(() => DefenseAnalysis, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'analysis_id',
    foreignKeyConstraintName: 'FK_defense_decisions_analysis',
  })
  analysis?: DefenseAnalysis;

  @Column({
    type: 'enum',
    enum: DefenseDecisionType,
    enumName: 'defense_decision_type',
  })
  decision: DefenseDecisionType;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** [CONCEPTO CONSEJO]; sin descargos no se pide. */
  @Column({ name: 'final_comment', type: 'text', nullable: true })
  finalComment: string | null;

  @Column({
    name: 'minutes_number',
    type: 'varchar',
    length: COUNCIL_MINUTES_MAX_LENGTH,
  })
  minutesNumber: string;

  /** `AAAA-MM-DD`. */
  @Column({ name: 'session_date', type: 'date' })
  sessionDate: string;

  @Column({ name: 'decided_by', type: 'uuid' })
  decidedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'decided_by',
    foreignKeyConstraintName: 'FK_defense_decisions_decided_by',
  })
  decidedBy?: User;

  @CreateDateColumn({ name: 'decided_at', type: 'timestamptz' })
  decidedAt: Date;
}
