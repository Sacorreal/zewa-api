import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Assembly } from '../../assemblies/entities/assembly.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import type { CaseTerms } from '../../sanction-settings/sanction-schedule';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { RespondentCapacity } from '../respondent-capacity';

/** Persona del censo (propietario o responsable) tal como quedó fijada en el expediente. */
export interface CaseOwner {
  membershipId: string;
  name: string;
  email: string | null;
}

export const CASE_FILE_LIMITS = {
  reason: 2_000,
  unitLocation: 160,
  resolutionNumber: 30,
  accountingVoucher: 60,
} as const;

/**
 * Datos del expediente (comunes a IPA y PSC). Lo que aparece en un acto se
 * fija cuando ocurre: el motivo, los propietarios, la ubicación y los plazos
 * al abrir el proceso; cada fecha, cuando sucede el acto que la origina.
 * Un cambio posterior en la configuración, el censo o la cuota no lo altera.
 */
@Entity('sanction_case_files')
export class SanctionCaseFile extends TenantScopedEntity {
  @PrimaryColumn({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @OneToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_case_files_process',
  })
  sanctionProcess?: SanctionProcess;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_sanction_case_files_tenant',
  })
  tenant?: Tenant;

  /** [MOTIVO]. */
  @Column({ type: 'text' })
  reason: string;

  /** [NOMBRE PROPIETARIO]: «A y B». */
  @Column({ name: 'owner_names', type: 'text' })
  ownerNames: string;

  @Column({ type: 'jsonb' })
  owners: CaseOwner[];

  /**
   * Responsables del proceso, fijados al abrirlo (IPA) o al citar (PSC): los
   * destinatarios principales de sus actos. En IPA, los propietarios.
   */
  @Column({
    name: 'respondent_capacity',
    type: 'enum',
    enum: RespondentCapacity,
    enumName: 'case_respondent_capacity',
    default: RespondentCapacity.Owner,
  })
  respondentCapacity: RespondentCapacity;

  @Column({ type: 'jsonb' })
  respondents: CaseOwner[];

  /** [UBICACION UNIDAD PRIVADA]. */
  @Column({
    name: 'unit_location',
    type: 'varchar',
    length: CASE_FILE_LIMITS.unitLocation,
  })
  unitLocation: string;

  /** Solo IPA: la asamblea del proceso. */
  @Column({ name: 'assembly_id', type: 'uuid', nullable: true })
  assemblyId: string | null;

  @ManyToOne(() => Assembly, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'assembly_id',
    foreignKeyConstraintName: 'FK_sanction_case_files_assembly',
  })
  assembly?: Assembly;

  /** [FECHA ASAMBLEA]. */
  @Column({ name: 'assembly_date', type: 'date', nullable: true })
  assemblyDate: string | null;

  /** Copia del cronograma al abrir el proceso. */
  @Column({ type: 'jsonb' })
  terms: CaseTerms;

  @Column({ name: 'summons_notified_on', type: 'date', nullable: true })
  summonsNotifiedOn: string | null;

  @Column({ name: 'defense_deadline', type: 'date', nullable: true })
  defenseDeadline: string | null;

  @Column({
    name: 'council_defense_response_deadline',
    type: 'date',
    nullable: true,
  })
  councilDefenseResponseDeadline: string | null;

  @Column({
    name: 'resolution_number',
    type: 'varchar',
    length: CASE_FILE_LIMITS.resolutionNumber,
    nullable: true,
  })
  resolutionNumber: string | null;

  @Column({ name: 'resolution_issued_on', type: 'date', nullable: true })
  resolutionIssuedOn: string | null;

  @Column({ name: 'resolution_notified_on', type: 'date', nullable: true })
  resolutionNotifiedOn: string | null;

  @Column({ name: 'appeal_deadline', type: 'date', nullable: true })
  appealDeadline: string | null;

  @Column({ name: 'judicial_deadline', type: 'date', nullable: true })
  judicialDeadline: string | null;

  @Column({ name: 'accounting_charge_on', type: 'date', nullable: true })
  accountingChargeOn: string | null;

  @Column({ name: 'appeal_filed_on', type: 'date', nullable: true })
  appealFiledOn: string | null;

  @Column({ name: 'council_response_deadline', type: 'date', nullable: true })
  councilResponseDeadline: string | null;

  /** [TRAMITE DE RECURSOS]. */
  @Column({ name: 'appeal_outcome', type: 'text', nullable: true })
  appealOutcome: string | null;

  /** [NUMERO SOPORTE CONTABLE]. */
  @Column({
    name: 'accounting_voucher',
    type: 'varchar',
    length: CASE_FILE_LIMITS.accountingVoucher,
    nullable: true,
  })
  accountingVoucher: string | null;

  /** Recordatorio de descargos ya enviado (se envía una sola vez). */
  @Column({
    name: 'defense_reminder_sent_at',
    type: 'timestamptz',
    nullable: true,
  })
  defenseReminderSentAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
