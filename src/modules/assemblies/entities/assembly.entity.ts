import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { AssemblyDocument } from './assembly-document.entity';
import { AssemblyProxy } from './assembly-proxy.entity';

export enum AssemblyType {
  Ordinary = 'ORDINARY',
  Extraordinary = 'EXTRAORDINARY',
}

/**
 * `DRAFT`: sin documentos ni poderes, fecha y tipo editables.
 * `IN_PROGRESS`: con documentos o poderes; solo admite agregar más.
 * `CLOSED`: expediente cerrado, totalmente inmutable.
 */
export enum AssemblyStatus {
  Draft = 'DRAFT',
  InProgress = 'IN_PROGRESS',
  Closed = 'CLOSED',
}

export const ASSEMBLY_NUMBER_UNIQUE = 'UQ_assemblies_tenant_number';

/** Asamblea general de copropietarios y su expediente documental. */
@Entity('assemblies')
@Unique(ASSEMBLY_NUMBER_UNIQUE, ['tenantId', 'number'])
export class Assembly extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_assemblies_tenant',
  })
  tenant?: Tenant;

  /** Consecutivo por conjunto; con el año de la fecha forma el código visible. */
  @Column({ type: 'integer' })
  number: number;

  @Column({ type: 'enum', enum: AssemblyType, enumName: 'assembly_type' })
  type: AssemblyType;

  /** Fecha de celebración (`YYYY-MM-DD`). */
  @Column({ name: 'held_on', type: 'date' })
  heldOn: string;

  @Column({
    type: 'enum',
    enum: AssemblyStatus,
    enumName: 'assembly_status',
    default: AssemblyStatus.Draft,
  })
  status: AssemblyStatus;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'FK_assemblies_created_by',
  })
  createdBy?: User;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ name: 'closed_by', type: 'uuid', nullable: true })
  closedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'closed_by',
    foreignKeyConstraintName: 'FK_assemblies_closed_by',
  })
  closedBy?: User;

  @OneToMany(() => AssemblyDocument, (document) => document.assembly)
  documents?: AssemblyDocument[];

  @OneToMany(() => AssemblyProxy, (proxy) => proxy.assembly)
  proxies?: AssemblyProxy[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
