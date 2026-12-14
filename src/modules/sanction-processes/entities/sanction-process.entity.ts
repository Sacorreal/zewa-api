import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';

/** Naturaleza del proceso; el valor es también su sigla en el código. */
export enum SanctionProcessType {
  /** Convivencia: faltas al reglamento de propiedad horizontal. */
  Coexistence = 'PSC',
  /** Incumplimiento de la participación en la asamblea general. */
  AssemblyParticipation = 'IPA',
}

/**
 * Estado del expediente. `OPEN`/`CLOSED` son los genéricos de los procesos
 * sin flujo; los demás son las etapas comunes de los flujos (IPA y PSC). Las
 * transiciones permitidas están en `sanction-process-transitions.ts`.
 */
export enum SanctionProcessStatus {
  Open = 'OPEN',
  Closed = 'CLOSED',
  /** PSC: hecho registrado por el administrador, aún editable. */
  Registered = 'REGISTERED',
  /** PSC: el Consejo confirmó la conducta; espera la fijación del valor y la citación. */
  Classified = 'CLASSIFIED',
  /** PSC: en conciliación previa ante el comité de convivencia (paso 5.3.1). */
  InConciliation = 'IN_CONCILIATION',
  /** PSC: cerrado sin sanción por acuerdo de conciliación (terminal). */
  Conciliated = 'CONCILIATED',
  /** PSC: anulado antes de la citación, con motivo. */
  Voided = 'VOIDED',
  /** Citación expedida, a la espera de una entrega efectiva. */
  PendingNotification = 'PENDING_NOTIFICATION',
  AwaitingDefense = 'AWAITING_DEFENSE',
  /** Presentó descargos: decide el Consejo. */
  DefenseReview = 'DEFENSE_REVIEW',
  /** No presentó descargos: el Consejo expide la resolución. */
  AwaitingResolution = 'AWAITING_RESOLUTION',
  /** Resolución de sanción expedida, a la espera de una entrega efectiva. */
  ResolutionNotification = 'RESOLUTION_NOTIFICATION',
  AppealWindow = 'APPEAL_WINDOW',
  AppealReview = 'APPEAL_REVIEW',
  /** Vía interna agotada: corre el plazo de impugnación judicial. */
  JudicialWindow = 'JUDICIAL_WINDOW',
  /** Venció el plazo judicial: el Consejo informa si hubo impugnación. */
  JudicialInquiry = 'JUDICIAL_INQUIRY',
  JudicialSuspended = 'JUDICIAL_SUSPENDED',
  /** Sanción en firme: espera la fecha de cargue o la ejecución de la medida. */
  Firm = 'FIRM',
  ChargeOrdered = 'CHARGE_ORDERED',
  Charged = 'CHARGED',
  PendingPayment = 'PENDING_PAYMENT',
  Paid = 'PAID',
  /** PSC: medida no pecuniaria con duración en firme, hasta su fecha de fin. */
  MeasureInProgress = 'MEASURE_IN_PROGRESS',
  /** PSC: cierre por cumplimiento de la medida no pecuniaria (terminal). */
  MeasureFulfilled = 'MEASURE_FULFILLED',
  Revoked = 'REVOKED',
  ExpiredTerms = 'EXPIRED_TERMS',
}

export const SANCTION_PROCESS_NUMBER_UNIQUE = 'UQ_sanction_processes_number';
export const SANCTION_PROCESS_CODE_UNIQUE = 'UQ_sanction_processes_code';
export const SANCTION_PROCESS_CODE_MAX_LENGTH = 80;

/**
 * Proceso sancionatorio de un inmueble. Su código se calcula una sola vez al
 * crearlo y se guarda: conserva el identificador histórico aunque cambien la
 * sigla del conjunto, la estructura o la configuración del consecutivo.
 */
@Entity('sanction_processes')
@Unique(SANCTION_PROCESS_NUMBER_UNIQUE, ['tenantId', 'type', 'year', 'number'])
@Unique(SANCTION_PROCESS_CODE_UNIQUE, ['tenantId', 'code'])
export class SanctionProcess extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_sanction_processes_tenant',
  })
  tenant?: Tenant;

  @Column({
    type: 'enum',
    enum: SanctionProcessType,
    enumName: 'sanction_process_type',
  })
  type: SanctionProcessType;

  /** Año calendario de creación: el consecutivo reinicia cada año. */
  @Column({ type: 'integer' })
  year: number;

  /** Consecutivo por conjunto, tipo y año. */
  @Column({ type: 'integer' })
  number: number;

  @Column({ type: 'varchar', length: SANCTION_PROCESS_CODE_MAX_LENGTH })
  code: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_sanction_processes_property',
  })
  property?: Property;

  @Column({
    type: 'enum',
    enum: SanctionProcessStatus,
    enumName: 'sanction_process_status',
    default: SanctionProcessStatus.Open,
  })
  status: SanctionProcessStatus;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'FK_sanction_processes_created_by',
  })
  createdBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
