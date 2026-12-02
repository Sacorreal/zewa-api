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

/** Estados generales; los flujos de cada tipo agregarán sus etapas. */
export enum SanctionProcessStatus {
  Open = 'OPEN',
  Closed = 'CLOSED',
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
