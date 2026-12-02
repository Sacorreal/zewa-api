import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SanctionProcessType } from './sanction-process.entity';

/**
 * Contador del consecutivo por conjunto, tipo y año. Es a la vez la
 * configuración del número inicial: fijar el próximo número `N` guarda
 * `last_number = N - 1`. Sin fila, el año empieza en 1.
 */
@Entity('sanction_process_sequences')
export class SanctionProcessSequence {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_sanction_process_sequences_tenant',
  })
  tenant?: Tenant;

  @PrimaryColumn({
    type: 'enum',
    enum: SanctionProcessType,
    enumName: 'sanction_process_type',
  })
  type: SanctionProcessType;

  @PrimaryColumn({ type: 'integer' })
  year: number;

  /** Último consecutivo asignado (o reservado por la configuración). */
  @Column({ name: 'last_number', type: 'integer' })
  lastNumber: number;
}
