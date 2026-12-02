import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { DefenseAnalysis } from './defense-analysis.entity';

/** Edición del comentario del agente. Solo se agregan: son la trazabilidad. */
@Entity('defense_analysis_revisions')
@Index('IDX_defense_analysis_revisions_analysis', ['analysisId', 'createdAt'])
export class DefenseAnalysisRevision extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_defense_analysis_revisions_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'analysis_id', type: 'uuid' })
  analysisId: string;

  @ManyToOne(() => DefenseAnalysis, (analysis) => analysis.revisions, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'analysis_id',
    foreignKeyConstraintName: 'FK_defense_analysis_revisions_analysis',
  })
  analysis?: DefenseAnalysis;

  @Column({ type: 'text' })
  comment: string;

  @Column({ name: 'edited_by', type: 'uuid' })
  editedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'edited_by',
    foreignKeyConstraintName: 'FK_defense_analysis_revisions_edited_by',
  })
  editedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
