import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { VerifiedCitation } from '../../../ai-context/agent-kit/labeled-sources';
import { SanctionAttachment } from '../../../sanction-cases/entities/sanction-attachment.entity';
import { SanctionProcess } from '../../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../../tenants/entities/tenant.entity';
import { User } from '../../../users/entities/user.entity';
import {
  CONCILIATION_LIMITS,
  ConciliationOutcome,
  WaiverChannel,
} from '../conciliation-rules';

/**
 * Etapa de conciliación previa de un expediente PSC (paso 5.3.1): se crea al
 * entrar en EN CONCILIACIÓN y guarda el plazo, el fundamento, la audiencia y
 * el resultado. Con resultado es inmutable (trigger `psc_conciliations_guard`).
 */
@Entity('psc_conciliations')
export class PscConciliation {
  @PrimaryColumn({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @OneToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_psc_conciliations_process',
  })
  sanctionProcess?: SanctionProcess;

  @Index('IDX_psc_conciliations_tenant')
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_psc_conciliations_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'entered_on', type: 'date' })
  enteredOn: string;

  /** [DIAS CONCILIACION COMITE] copiado del cronograma al entrar. */
  @Column({ name: 'term_days', type: 'smallint' })
  termDays: number;

  /** [FECHA LIMITE CONCILIACION]. */
  @Column({ type: 'date' })
  deadline: string;

  /** [FUNDAMENTO CONCILIACION]: citas de la decisión de conciliación. */
  @Column({ type: 'jsonb' })
  basis: VerifiedCitation[];

  @Column({ name: 'hearing_date', type: 'date', nullable: true })
  hearingDate: string | null;

  /** `HH:MM` (24 h). */
  @Column({ name: 'hearing_time', type: 'varchar', length: 5, nullable: true })
  hearingTime: string | null;

  @Column({
    name: 'hearing_place',
    type: 'varchar',
    length: CONCILIATION_LIMITS.place,
    nullable: true,
  })
  hearingPlace: string | null;

  /** Veces que se programó la audiencia (la inicial y una reprogramación). */
  @Column({ name: 'schedule_count', type: 'smallint', default: 0 })
  scheduleCount: number;

  @Column({ name: 'scheduled_by', type: 'uuid', nullable: true })
  scheduledById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'scheduled_by',
    foreignKeyConstraintName: 'FK_psc_conciliations_scheduled_by',
  })
  scheduledBy?: User | null;

  @Column({
    type: 'enum',
    enum: ConciliationOutcome,
    enumName: 'psc_conciliation_outcome',
    nullable: true,
  })
  outcome: ConciliationOutcome | null;

  @Column({ name: 'outcome_on', type: 'date', nullable: true })
  outcomeOn: string | null;

  @Column({
    name: 'waiver_channel',
    type: 'enum',
    enum: WaiverChannel,
    enumName: 'psc_conciliation_waiver_channel',
    nullable: true,
  })
  waiverChannel: WaiverChannel | null;

  /** Quién renunció por el formulario (nombre del destinatario del enlace). */
  @Column({
    name: 'waived_by_name',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  waivedByName: string | null;

  /** [MOTIVO RENUNCIA CONCILIACION], opcional. */
  @Column({ name: 'waiver_reason', type: 'text', nullable: true })
  waiverReason: string | null;

  /** [COMPROMISOS CONCILIACION]; solo con acuerdo. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  commitments: string[];

  /** Acta de la audiencia o escrito de renuncia (adjunto `CONCILIATION_RECORD`). */
  @Column({ name: 'record_attachment_id', type: 'uuid', nullable: true })
  recordAttachmentId: string | null;

  @ManyToOne(() => SanctionAttachment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'record_attachment_id',
    foreignKeyConstraintName: 'FK_psc_conciliations_record',
  })
  recordAttachment?: SanctionAttachment | null;

  /** Miembro del comité que registró el resultado; `null` si fue el sistema o el formulario. */
  @Column({ name: 'recorded_by', type: 'uuid', nullable: true })
  recordedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'recorded_by',
    foreignKeyConstraintName: 'FK_psc_conciliations_recorded_by',
  })
  recordedBy?: User | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
