import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Property } from '../../properties/entities/property.entity';
import { PropertyCensusRecord } from './property-census-record.entity';

export enum VehicleKind {
  Car = 'CAR',
  Motorcycle = 'MOTORCYCLE',
  PickupVan = 'PICKUP_VAN',
  Bicycle = 'BICYCLE',
  Other = 'OTHER',
}

/** Clases que circulan sin placa; las demás la exigen. */
export const VEHICLE_KINDS_WITHOUT_PLATE: readonly VehicleKind[] = [
  VehicleKind.Bicycle,
  VehicleKind.Other,
];

export const VEHICLE_LIMITS = {
  brand: 50,
  model: 50,
  color: 30,
  plate: 10,
} as const;

export const VEHICLE_PLATE_UNIQUE = 'UQ_property_vehicles_tenant_plate';

/** Vehículo de una unidad (censo). La placa no se repite en el conjunto. */
@Entity('property_vehicles')
@Index(VEHICLE_PLATE_UNIQUE, ['tenantId', 'plate'], {
  unique: true,
  where: '"plate" IS NOT NULL',
})
export class PropertyVehicle extends PropertyCensusRecord {
  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'property_id' })
  property?: Property;

  @Column({ type: 'enum', enum: VehicleKind, enumName: 'vehicle_kind' })
  kind: VehicleKind;

  @Column({ type: 'varchar', length: VEHICLE_LIMITS.brand, nullable: true })
  brand: string | null;

  /** Línea o año del modelo, como lo informa la persona. */
  @Column({ type: 'varchar', length: VEHICLE_LIMITS.model, nullable: true })
  model: string | null;

  @Column({ type: 'varchar', length: VEHICLE_LIMITS.color, nullable: true })
  color: string | null;

  /** Normalizada: mayúsculas, sin espacios ni guiones (`abc-123` → `ABC123`). */
  @Column({ type: 'varchar', length: VEHICLE_LIMITS.plate, nullable: true })
  plate: string | null;
}
