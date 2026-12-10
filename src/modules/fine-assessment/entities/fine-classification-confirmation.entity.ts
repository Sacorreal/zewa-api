import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { FineSchedule } from './fine-schedule.entity';
import { FineClassification } from './fine-classification.entity';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import type { ConciliationDecision } from '../rules/fine-conciliation';

export const FINE_CONFIRMATION_PROCESS_UNIQUE =
  'UQ_fine_classification_confirmations_process';

/**
 * Conducta, agravantes y atenuantes que confirmó el Consejo para un proceso
 * PSC. Una por proceso, inmutable.
 */
@Entity('fine_classification_confirmations')
@Index(FINE_CONFIRMATION_PROCESS_UNIQUE, ['tenantId', 'sanctionProcessId'], {
  unique: true,
})
export class FineClassificationConfirmation extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  /** `null` si el Consejo clasificó sin propuesta del agente. */
  @Column({ name: 'classification_id', type: 'uuid', nullable: true })
  classificationId: string | null;

  @Column({ name: 'schedule_id', type: 'uuid' })
  scheduleId: string;

  @Column({ name: 'conduct_key', type: 'varchar', length: 60 })
  conductKey: string;

  @Column({ name: 'modifier_keys', type: 'jsonb' })
  modifierKeys: string[];

  /** Obligatoria si se aparta de la propuesta del agente o no la hay. */
  @Column({ type: 'text', nullable: true })
  justification: string | null;

  /**
   * Si el expediente pasa por la conciliación previa, decidido al confirmar
   * con la regla de la conducta (CA-24). `null` en las confirmaciones
   * anteriores a la decisión.
   */
  @Column({ type: 'jsonb', nullable: true })
  conciliation: ConciliationDecision | null;

  @Column({ name: 'confirmed_by', type: 'uuid' })
  confirmedById: string;

  @CreateDateColumn({ name: 'confirmed_at', type: 'timestamptz' })
  confirmedAt: Date;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_fine_classification_confirmations_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'confirmed_by',
    foreignKeyConstraintName:
      'FK_fine_classification_confirmations_confirmed_by',
  })
  confirmedBy?: User;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName:
      'FK_fine_classification_confirmations_sanction_process',
  })
  sanctionProcess?: SanctionProcess;

  @ManyToOne(() => FineClassification, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'classification_id',
    foreignKeyConstraintName:
      'FK_fine_classification_confirmations_classification',
  })
  classification?: FineClassification;

  @ManyToOne(() => FineSchedule, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'schedule_id',
    foreignKeyConstraintName: 'FK_fine_classification_confirmations_schedule',
  })
  schedule?: FineSchedule;
}
