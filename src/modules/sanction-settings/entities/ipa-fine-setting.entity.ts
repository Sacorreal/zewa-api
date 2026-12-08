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
import { FineUnit } from '../../fine-assessment/rules/fine-rule';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { IPA_FINE_LIMITS, type IpaFineUnit } from '../ipa-fine-setting';

/**
 * Constante [EQUIVALENCIA SANCION] del conjunto con su fundamento (una fila
 * por tenant). Sin fila, el conjunto aún no la ha configurado.
 */
@Entity('ipa_fine_settings')
export class IpaFineSetting {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @OneToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_ipa_fine_settings_tenant',
  })
  tenant?: Tenant;

  @Column({
    type: 'enum',
    enum: [FineUnit.Installments, FineUnit.Percent],
    enumName: 'ipa_fine_unit',
  })
  unit: IpaFineUnit;

  @Column({ type: 'smallint' })
  value: number;

  @Column({ type: 'varchar', length: IPA_FINE_LIMITS.basis })
  basis: string;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_ipa_fine_settings_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
