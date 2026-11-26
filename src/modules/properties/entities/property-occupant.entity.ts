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

export enum PropertyRelation {
  Owner = 'OWNER',
  Lessee = 'LESSEE',
}

/** El administrador registra; cada persona confirma su relación (flujo por correo, pendiente). */
export enum OccupantStatus {
  Pending = 'PENDING',
  Confirmed = 'CONFIRMED',
}

export const PROPERTY_OCCUPANT_UNIQUE =
  'UQ_property_occupants_property_membership_relation';

/** Relación de una persona del conjunto con un inmueble (propietario o arrendatario). */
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

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
