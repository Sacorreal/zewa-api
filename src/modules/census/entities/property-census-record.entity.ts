import {
  Column,
  CreateDateColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';

/**
 * Registro del censo que pertenece a una unidad y no a una persona (vehículos,
 * mascotas). Cada subclase declara su relación con `Property` para nombrar su
 * llave foránea.
 */
export abstract class PropertyCensusRecord extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
