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
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';

/**
 * Cronograma de los procesos sancionatorios de un conjunto (una fila por
 * tenant). Sin fila, aplican los valores por defecto. Lo edita el SUPERADMIN.
 */
@Entity('sanction_schedules')
export class SanctionScheduleEntity {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @OneToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_sanction_schedules_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'council_response_days', type: 'smallint' })
  councilResponseDays: number;

  @Column({ name: 'judicial_margin_days', type: 'smallint' })
  judicialMarginDays: number;

  @Column({ name: 'ipa_defense_days', type: 'smallint' })
  ipaDefenseDays: number;

  @Column({ name: 'psc_defense_days', type: 'smallint' })
  pscDefenseDays: number;

  @Column({ name: 'appeal_days', type: 'smallint' })
  appealDays: number;

  @Column({ name: 'committee_conciliation_days', type: 'smallint' })
  committeeConciliationDays: number;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_sanction_schedules_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
