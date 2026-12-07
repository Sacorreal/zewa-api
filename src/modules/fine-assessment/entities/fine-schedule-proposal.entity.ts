import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Assembly } from '../../assemblies/entities/assembly.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import type { VerifiedScheduleProposal } from '../schedule/fine-schedule-proposal';
import { FineAgentRun } from './fine-agent-run.entity';

export const FINE_PROPOSAL_RUNNING_TENANT_UNIQUE =
  'UQ_fine_schedule_proposals_running_tenant';
export const FINE_PROPOSAL_RUNNING_ASSEMBLY_UNIQUE =
  'UQ_fine_schedule_proposals_running_assembly';

/**
 * Propuesta de tabla de tasación del agente, para el conjunto
 * (`assemblyId = null`) o para una asamblea. Nunca se usa para tasar:
 * solo sirve de base a una versión que confirme el administrador.
 */
@Entity('fine_schedule_proposals')
@Index('IDX_fine_schedule_proposals_scope', ['tenantId', 'assemblyId'])
@Index(FINE_PROPOSAL_RUNNING_TENANT_UNIQUE, ['tenantId'], {
  unique: true,
  where: `"status" = 'RUNNING' AND "assembly_id" IS NULL`,
})
@Index(FINE_PROPOSAL_RUNNING_ASSEMBLY_UNIQUE, ['tenantId', 'assemblyId'], {
  unique: true,
  where: `"status" = 'RUNNING' AND "assembly_id" IS NOT NULL`,
})
export class FineScheduleProposal extends FineAgentRun {
  @Column({ name: 'assembly_id', type: 'uuid', nullable: true })
  assemblyId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  proposal: VerifiedScheduleProposal | null;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_fine_schedule_proposals_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'requested_by',
    foreignKeyConstraintName: 'FK_fine_schedule_proposals_requested_by',
  })
  requestedBy?: User;

  @ManyToOne(() => Assembly, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'assembly_id',
    foreignKeyConstraintName: 'FK_fine_schedule_proposals_assembly',
  })
  assembly?: Assembly;
}
