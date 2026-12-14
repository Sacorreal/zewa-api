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
import { Tenant } from '../../../tenants/entities/tenant.entity';
import { User } from '../../../users/entities/user.entity';

/**
 * Habilitación de la etapa de conciliación previa ante el comité de
 * convivencia (una fila por tenant). Sin fila, la etapa no está habilitada.
 */
@Entity('conciliation_stage_settings')
export class ConciliationStageSetting {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @OneToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_conciliation_stage_settings_tenant',
  })
  tenant?: Tenant;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_conciliation_stage_settings_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
