import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';

/**
 * Consecutivo de las actas del Consejo por conjunto y año. Es a la vez la
 * configuración del número inicial: fijar el próximo número `N` guarda
 * `last_number = N - 1`. Sin fila, el año empieza en 1.
 */
@Entity('council_minutes_sequences')
@Check('CHK_council_minutes_sequences_last_number', `"last_number" >= 0`)
export class CouncilMinutesSequence {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_council_minutes_sequences_tenant',
  })
  tenant?: Tenant;

  @PrimaryColumn({ type: 'integer' })
  year: number;

  /** Último consecutivo asignado (o reservado por la configuración). */
  @Column({ name: 'last_number', type: 'integer' })
  lastNumber: number;
}
