import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Membership } from '../../users/entities/membership.entity';
import { Property } from './property.entity';

/** `RESIDENT`: persona que habita la unidad con el propietario o el arrendatario (su hogar). */
export enum PropertyRelation {
  Owner = 'OWNER',
  Lessee = 'LESSEE',
  Resident = 'RESIDENT',
}

/** Parentesco de un residente con el titular del hogar (propietario o arrendatario). */
export enum HouseholdKinship {
  Spouse = 'SPOUSE',
  Child = 'CHILD',
  Parent = 'PARENT',
  Sibling = 'SIBLING',
  Grandchild = 'GRANDCHILD',
  OtherRelative = 'OTHER_RELATIVE',
  NonRelative = 'NON_RELATIVE',
}

/** El administrador registra; cada persona confirma su relación (flujo por correo, pendiente). */
export enum OccupantStatus {
  Pending = 'PENDING',
  Confirmed = 'CONFIRMED',
}

export const PROPERTY_OCCUPANT_UNIQUE =
  'UQ_property_occupants_property_membership_relation';
export const PROPERTY_OCCUPANT_UNIQUE_COLUMNS = [
  'property_id',
  'membership_id',
  'relation',
];

/** Relación de una persona del conjunto con un inmueble (propietario, arrendatario o residente). */
@Entity('property_occupants')
@Unique(PROPERTY_OCCUPANT_UNIQUE, ['propertyId', 'membershipId', 'relation'])
export class PropertyOccupant extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'property_id' })
  property?: Property;

  @Index()
  @Column({ name: 'membership_id', type: 'uuid' })
  membershipId: string;

  @ManyToOne(() => Membership, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'membership_id' })
  membership?: Membership;

  @Column({
    type: 'enum',
    enum: PropertyRelation,
    enumName: 'property_relation',
  })
  relation: PropertyRelation;

  @Column({
    type: 'enum',
    enum: OccupantStatus,
    enumName: 'occupant_status',
    default: OccupantStatus.Pending,
  })
  status: OccupantStatus;

  /** Fecha de llegada al inmueble (arrendatarios y residentes). */
  @Column({ name: 'arrival_on', type: 'date', nullable: true })
  arrivalOn: string | null;

  /** Solo residentes. */
  @Column({
    type: 'enum',
    enum: HouseholdKinship,
    enumName: 'household_kinship',
    nullable: true,
  })
  kinship: HouseholdKinship | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
