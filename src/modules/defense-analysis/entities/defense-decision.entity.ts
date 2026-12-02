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
import { DefenseAnalysis } from './defense-analysis.entity';

export enum DefenseDecisionType {
  Impose = 'IMPOSE',
  NotImpose = 'NOT_IMPOSE',
}

export const DEFENSE_DECISION_PROCESS_UNIQUE =
  'UQ_defense_decisions_sanction_process';

/**
 * Decisión que adoptó el Consejo de Administración sobre los descargos, la
 * registra el administrador. Una por proceso e inmutable. Guarda el
 * comentario vigente al decidir: es el que se usa para responder.
 */
@Entity('defense_decisions')
@Unique(DEFENSE_DECISION_PROCESS_UNIQUE, ['tenantId', 'sanctionProcessId'])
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

  @Column({ name: 'analysis_id', type: 'uuid' })
  analysisId: string;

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

  @Column({ name: 'final_comment', type: 'text' })
  finalComment: string;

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
