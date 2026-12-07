import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { FineSchedule } from './fine-schedule.entity';
import type { FineClassificationResult } from '../classification/fine-suggestions';
import { FineAgentRun } from './fine-agent-run.entity';

export const FINE_CLASSIFICATION_RUNNING_UNIQUE =
  'UQ_fine_classifications_running';

/** Clasificación de un hecho PSC en el catálogo de conductas de una versión de la tabla. */
@Entity('fine_classifications')
@Index('IDX_fine_classifications_process', ['tenantId', 'sanctionProcessId'])
@Index(FINE_CLASSIFICATION_RUNNING_UNIQUE, ['tenantId', 'sanctionProcessId'], {
  unique: true,
  where: `"status" = 'RUNNING'`,
})
export class FineClassification extends FineAgentRun {
  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @Column({ name: 'schedule_id', type: 'uuid' })
  scheduleId: string;

  @Column({ type: 'jsonb', nullable: true })
  result: FineClassificationResult | null;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_fine_classifications_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'requested_by',
    foreignKeyConstraintName: 'FK_fine_classifications_requested_by',
  })
  requestedBy?: User;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_fine_classifications_sanction_process',
  })
  sanctionProcess?: SanctionProcess;

  @ManyToOne(() => FineSchedule, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'schedule_id',
    foreignKeyConstraintName: 'FK_fine_classifications_schedule',
  })
  schedule?: FineSchedule;
}
