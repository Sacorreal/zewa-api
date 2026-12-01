import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
  type ValueTransformer,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';

/** Quién habita el inmueble. `null` mientras no se ha registrado el censo. */
export enum PropertyOccupancy {
  OwnerOccupied = 'OWNER_OCCUPIED',
  Leased = 'LEASED',
  Vacant = 'VACANT',
}

export const PROPERTY_UNIQUE = 'UQ_properties_tenant_tower_unit';
export const PROPERTY_CODE_MAX_LENGTH = 20;

/** `numeric` llega como texto desde PostgreSQL; se expone como número. */
const decimalTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

/**
 * Unidad privada del conjunto (apartamento o casa) identificada por torre y
 * número. Torre y apartamento forman la estructura del conjunto: solo la
 * registra el SUPERADMIN (CSV al crear el cliente) y es la única fuente de
 * esos valores en toda la plataforma. El administrador completa coeficiente y ocupación.
 */
@Entity('properties')
@Unique(PROPERTY_UNIQUE, ['tenantId', 'tower', 'unit'])
export class Property extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  @Column({ type: 'varchar', length: PROPERTY_CODE_MAX_LENGTH })
  tower: string;

  @Column({ type: 'varchar', length: PROPERTY_CODE_MAX_LENGTH })
  unit: string;

  /** Coeficiente de copropiedad en porcentaje (Ley 675, art. 25); `null` hasta que el administrador lo registre. */
  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: decimalTransformer,
  })
  coefficient: number | null;

  @Column({
    type: 'enum',
    enum: PropertyOccupancy,
    enumName: 'property_occupancy',
    nullable: true,
  })
  occupancy: PropertyOccupancy | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
