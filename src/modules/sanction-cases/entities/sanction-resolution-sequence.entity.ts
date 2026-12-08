import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';

/** Consecutivo de resoluciones por conjunto y año, compartido por IPA y PSC. */
@Entity('sanction_resolution_sequences')
export class SanctionResolutionSequence {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_sanction_resolution_sequences_tenant',
  })
  tenant?: Tenant;

  @PrimaryColumn({ type: 'integer' })
  year: number;

  @Column({ name: 'last_number', type: 'integer' })
  lastNumber: number;
}
