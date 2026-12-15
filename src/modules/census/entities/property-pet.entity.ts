import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { Property } from '../../properties/entities/property.entity';
import { PropertyCensusRecord } from './property-census-record.entity';

export enum PetKind {
  Dog = 'DOG',
  Cat = 'CAT',
  Bird = 'BIRD',
  Fish = 'FISH',
  Other = 'OTHER',
}

export const PET_LIMITS = {
  breed: 60,
  name: 60,
  maxQuantity: 50,
} as const;

/** Mascota (o grupo de mascotas, con `quantity`) de una unidad (censo). */
@Entity('property_pets')
export class PropertyPet extends PropertyCensusRecord {
  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'property_id' })
  property?: Property;

  @Column({ type: 'enum', enum: PetKind, enumName: 'pet_kind' })
  kind: PetKind;

  /** Raza o especie. */
  @Column({ type: 'varchar', length: PET_LIMITS.breed, nullable: true })
  breed: string | null;

  @Column({ type: 'varchar', length: PET_LIMITS.name, nullable: true })
  name: string | null;

  @Column({ type: 'smallint', default: 1 })
  quantity: number;
}
