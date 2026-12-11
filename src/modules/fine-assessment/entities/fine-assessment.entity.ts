import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type ValueTransformer,
} from 'typeorm';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { FineSchedule } from './fine-schedule.entity';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import type { FixedFineBreakdown } from '../rules/fine-calculator';
import {
  type FineRule,
  FineSanctionKind,
  type NonPecuniaryMeasure,
} from '../rules/fine-rule';

export const FINE_ASSESSMENT_PROCESS_UNIQUE = 'UQ_fine_assessments_process';

const pesosTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

/**
 * Sanción fijada en un proceso (multa en pesos o medida no pecuniaria), con
 * su desglose y una copia de la regla aplicada. Una por proceso e inmutable:
 * un cambio posterior de la tabla, la cuota o el historial no la altera.
 */
@Entity('fine_assessments')
@Check(
  'CHK_fine_assessments_kind',
  `("sanction_kind" = 'PECUNIARY' AND "amount" IS NOT NULL AND "equivalence" IS NOT NULL AND "measure" IS NULL) OR ("sanction_kind" = 'NON_PECUNIARY' AND "amount" IS NULL AND "equivalence" IS NULL AND "measure" IS NOT NULL)`,
)
@Index(FINE_ASSESSMENT_PROCESS_UNIQUE, ['tenantId', 'sanctionProcessId'], {
  unique: true,
})
export class FineAssessment extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  /** `null` si se tasó con la regla de respaldo del flujo. */
  @Column({ name: 'schedule_id', type: 'uuid', nullable: true })
  scheduleId: string | null;

  @Column({ type: 'jsonb' })
  rule: FineRule;

  @Column({ type: 'jsonb' })
  breakdown: FixedFineBreakdown;

  @Column({
    name: 'sanction_kind',
    type: 'enum',
    enum: FineSanctionKind,
    enumName: 'fine_assessment_kind',
    default: FineSanctionKind.Pecuniary,
  })
  sanctionKind: FineSanctionKind;

  /** Solo la multa: valor en pesos. */
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 0,
    nullable: true,
    transformer: pesosTransformer,
  })
  amount: number | null;

  /** Solo la multa: «dos (2) cuotas de la expensa común». */
  @Column({ type: 'text', nullable: true })
  equivalence: string | null;

  /** Solo la sanción no pecuniaria: la medida del escalón aplicado. */
  @Column({ type: 'jsonb', nullable: true })
  measure: NonPecuniaryMeasure | null;

  @Column({ type: 'text' })
  basis: string;

  /** Solo PSC: nombre de la conducta confirmada. */
  @Column({ type: 'text', nullable: true })
  conduct: string | null;

  /** `null` si lo fijó el sistema (p. ej. al confirmar el listado IPA). */
  @Column({ name: 'assessed_by', type: 'uuid', nullable: true })
  assessedById: string | null;

  @CreateDateColumn({ name: 'assessed_at', type: 'timestamptz' })
  assessedAt: Date;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_fine_assessments_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'assessed_by',
    foreignKeyConstraintName: 'FK_fine_assessments_assessed_by',
  })
  assessedBy?: User;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_fine_assessments_sanction_process',
  })
  sanctionProcess?: SanctionProcess;

  @ManyToOne(() => FineSchedule, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'schedule_id',
    foreignKeyConstraintName: 'FK_fine_assessments_schedule',
  })
  schedule?: FineSchedule;
}
