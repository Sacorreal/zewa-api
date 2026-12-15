import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import {
  decimalTransformer,
  Property,
  PROPERTY_CODE_MAX_LENGTH,
} from './property.entity';

export const PROPERTY_PARKING_POSITION_UNIQUE =
  'UQ_property_parkings_property_position';
export const PROPERTY_PARKING_NUMBER_UNIQUE =
  'UQ_property_parkings_property_number';

/**
 * Parqueadero privado de una unidad, registrado con la estructura del
 * conjunto. Una unidad tiene hasta `tenants.parkings_per_unit`; `position` es
 * el orden de sus columnas en el CSV (1, 2...). Se borra con su inmueble.
 */
@Entity('property_parkings')
@Index(PROPERTY_PARKING_POSITION_UNIQUE, ['propertyId', 'position'], {
  unique: true,
})
@Index(PROPERTY_PARKING_NUMBER_UNIQUE, ['propertyId', 'number'], {
  unique: true,
})
export class PropertyParking extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'property_id' })
  property?: Property;

  @Column({ type: 'smallint' })
  position: number;

  /** Número del parqueadero (p. ej. 12 o P-12). */
  @Column({ type: 'varchar', length: PROPERTY_CODE_MAX_LENGTH })
  number: string;

  /** Coeficiente de copropiedad del parqueadero en porcentaje; opcional. */
  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: decimalTransformer,
  })
  coefficient: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
