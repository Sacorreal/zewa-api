import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Assembly } from '../../assemblies/entities/assembly.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { IpaBatchItem } from './ipa-batch-item.entity';

export enum IpaBatchStatus {
  Draft = 'DRAFT',
  Confirmed = 'CONFIRMED',
}

/**
 * Listado de unidades que incumplieron su participación en una asamblea. En
 * borrador se arma y se revisa la tasación; al confirmarlo se abre un
 * expediente por unidad y queda inmutable.
 */
@Entity('ipa_batches')
@Index('UQ_ipa_batches_draft', ['tenantId', 'assemblyId'], {
  unique: true,
  where: `"status" = 'DRAFT'`,
})
export class IpaBatch extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  @Column({ name: 'assembly_id', type: 'uuid' })
  assemblyId: string;

  @ManyToOne(() => Assembly, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assembly_id' })
  assembly?: Assembly;

  @Column({
    type: 'enum',
    enum: IpaBatchStatus,
    enumName: 'ipa_batch_status',
    default: IpaBatchStatus.Draft,
  })
  status: IpaBatchStatus;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ name: 'confirmed_by', type: 'uuid', nullable: true })
  confirmedById: string | null;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @OneToMany(() => IpaBatchItem, (item) => item.batch)
  items?: IpaBatchItem[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
