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
import { Property } from '../../properties/entities/property.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import type { CouncilAuthorityBasis } from '../../sanction-settings/council-authority';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { Membership } from '../../users/entities/membership.entity';
import { User } from '../../users/entities/user.entity';
import { IncidentTimeKind } from '../incident-time';
import {
  OffenderCapacity,
  PSC_INCIDENT_LIMITS,
  ReportSource,
} from '../psc-incident';

/**
 * Hecho de un proceso de convivencia (paso 5.1): lo registra el
 * administrador y solo se edita mientras el proceso está en REGISTRO (trigger
 * `psc_incidents_guard`). La facultad del Consejo se copia al abrirlo y no
 * cambia. Los datos de quien reporta son internos: ninguna plantilla los usa.
 */
@Entity('psc_incidents')
export class PscIncident {
  @PrimaryColumn({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @OneToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_psc_incidents_process',
  })
  sanctionProcess?: SanctionProcess;

  @Index('IDX_psc_incidents_tenant')
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_psc_incidents_tenant',
  })
  tenant?: Tenant;

  /** [FECHA HECHO], `AAAA-MM-DD`. */
  @Column({ name: 'occurred_on', type: 'date' })
  occurredOn: string;

  @Column({
    name: 'time_kind',
    type: 'enum',
    enum: IncidentTimeKind,
    enumName: 'psc_incident_time_kind',
  })
  timeKind: IncidentTimeKind;

  /** `HH:MM`: hora exacta o inicio de la franja. */
  @Column({ name: 'time_from', type: 'varchar', length: 5, nullable: true })
  timeFrom: string | null;

  @Column({ name: 'time_to', type: 'varchar', length: 5, nullable: true })
  timeTo: string | null;

  /** [LUGAR HECHO]. */
  @Column({ type: 'varchar', length: PSC_INCIDENT_LIMITS.place })
  place: string;

  @Column({
    name: 'report_source',
    type: 'enum',
    enum: ReportSource,
    enumName: 'psc_report_source',
  })
  reportSource: ReportSource;

  @Column({
    name: 'report_source_other',
    type: 'varchar',
    length: PSC_INCIDENT_LIMITS.reportSourceOther,
    nullable: true,
  })
  reportSourceOther: string | null;

  @Column({
    name: 'reporter_name',
    type: 'varchar',
    length: PSC_INCIDENT_LIMITS.reporterName,
    nullable: true,
  })
  reporterName: string | null;

  @Column({ name: 'reporter_property_id', type: 'uuid', nullable: true })
  reporterPropertyId: string | null;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'reporter_property_id',
    foreignKeyConstraintName: 'FK_psc_incidents_reporter_property',
  })
  reporterProperty?: Property | null;

  @Column({
    name: 'reporter_contact',
    type: 'varchar',
    length: PSC_INCIDENT_LIMITS.reporterContact,
    nullable: true,
  })
  reporterContact: string | null;

  @Column({
    name: 'offender_capacity',
    type: 'enum',
    enum: OffenderCapacity,
    enumName: 'psc_offender_capacity',
  })
  offenderCapacity: OffenderCapacity;

  /** [MOTIVO]: el hecho con modo, tiempo y lugar. */
  @Column({ type: 'text' })
  description: string;

  /** Parte afectada elegida del censo; `null` si se escribió a mano o no hay. */
  @Column({
    name: 'affected_party_membership_id',
    type: 'uuid',
    nullable: true,
  })
  affectedPartyMembershipId: string | null;

  @ManyToOne(() => Membership, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'affected_party_membership_id',
    foreignKeyConstraintName: 'FK_psc_incidents_affected_party',
  })
  affectedPartyMembership?: Membership | null;

  /** Copia del nombre (también de una persona del censo). */
  @Column({
    name: 'affected_party_name',
    type: 'varchar',
    length: PSC_INCIDENT_LIMITS.affectedPartyName,
    nullable: true,
  })
  affectedPartyName: string | null;

  @Column({
    name: 'affected_party_email',
    type: 'varchar',
    length: PSC_INCIDENT_LIMITS.affectedPartyEmail,
    nullable: true,
  })
  affectedPartyEmail: string | null;

  /** Multa sucesiva: expediente PSC anterior por el mismo incumplimiento. */
  @Column({ name: 'previous_process_id', type: 'uuid', nullable: true })
  previousProcessId: string | null;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'previous_process_id',
    foreignKeyConstraintName: 'FK_psc_incidents_previous_process',
  })
  previousProcess?: SanctionProcess | null;

  /**
   * Expediente PSC CONCILIADO cuyo acuerdo se incumplió, si este hecho nace de
   * ese incumplimiento: el expediente no vuelve a la conciliación (CA-11).
   */
  @Column({
    name: 'breached_agreement_process_id',
    type: 'uuid',
    nullable: true,
  })
  breachedAgreementProcessId: string | null;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'breached_agreement_process_id',
    foreignKeyConstraintName: 'FK_psc_incidents_breached_agreement',
  })
  breachedAgreementProcess?: SanctionProcess | null;

  /** [FUNDAMENTO COMPETENCIA CONSEJO] vigente al abrir el expediente. */
  @Column({ name: 'council_authority', type: 'jsonb' })
  councilAuthority: CouncilAuthorityBasis;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'FK_psc_incidents_created_by',
  })
  createdBy?: User;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_psc_incidents_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
