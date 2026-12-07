import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Assembly } from '../../assemblies/entities/assembly.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { FineScheduleProposal } from './fine-schedule-proposal.entity';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import type { SourceRole } from '../../ai-context/agent-kit/labeled-sources';
import type { FineRule } from '../rules/fine-rule';

export const FINE_SCHEDULE_TENANT_VERSION_UNIQUE =
  'UQ_fine_schedules_tenant_version';
export const FINE_SCHEDULE_ASSEMBLY_VERSION_UNIQUE =
  'UQ_fine_schedules_assembly_version';

/** Versión de un documento normativo en la que se apoyó la tabla. */
export interface ScheduleSourceFingerprint {
  documentId: string;
  name: string;
  role: SourceRole;
  fingerprint: string | null;
}

/**
 * Versión confirmada de la tabla de tasación (del conjunto o de una
 * asamblea). Solo se inserta: corregirla crea otra versión y los procesos
 * ya tasados conservan la suya.
 */
@Entity('fine_schedules')
@Index(FINE_SCHEDULE_TENANT_VERSION_UNIQUE, ['tenantId', 'version'], {
  unique: true,
  where: `"assembly_id" IS NULL`,
})
@Index(
  FINE_SCHEDULE_ASSEMBLY_VERSION_UNIQUE,
  ['tenantId', 'assemblyId', 'version'],
  { unique: true, where: `"assembly_id" IS NOT NULL` },
)
export class FineSchedule extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'assembly_id', type: 'uuid', nullable: true })
  assemblyId: string | null;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'jsonb' })
  rules: FineRule[];

  @Column({ name: 'source_fingerprints', type: 'jsonb' })
  sourceFingerprints: ScheduleSourceFingerprint[];

  @Column({ name: 'proposal_id', type: 'uuid', nullable: true })
  proposalId: string | null;

  /** Por qué el administrador resolvió así los conflictos de la propuesta. */
  @Column({ type: 'text', nullable: true })
  justification: string | null;

  @Column({ name: 'confirmed_by', type: 'uuid' })
  confirmedById: string;

  @CreateDateColumn({ name: 'confirmed_at', type: 'timestamptz' })
  confirmedAt: Date;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_fine_schedules_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'confirmed_by',
    foreignKeyConstraintName: 'FK_fine_schedules_confirmed_by',
  })
  confirmedBy?: User;

  @ManyToOne(() => Assembly, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'assembly_id',
    foreignKeyConstraintName: 'FK_fine_schedules_assembly',
  })
  assembly?: Assembly;

  @ManyToOne(() => FineScheduleProposal, {
    onDelete: 'RESTRICT',
    nullable: true,
  })
  @JoinColumn({
    name: 'proposal_id',
    foreignKeyConstraintName: 'FK_fine_schedules_proposal',
  })
  proposal?: FineScheduleProposal;
}
