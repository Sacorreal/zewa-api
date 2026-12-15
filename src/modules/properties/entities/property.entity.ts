import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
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

/** Unicidad de la unidad: dentro de su agrupación o, sin agrupación, en el conjunto. */
export const PROPERTY_SECTION_UNIT_UNIQUE = 'UQ_properties_tenant_section_unit';
export const PROPERTY_UNIT_UNIQUE = 'UQ_properties_tenant_unit';
export const PROPERTY_CODE_MAX_LENGTH = 20;
export const MONTHLY_FEE_MAX_DIGITS = 14;
export const AGENCY_NAME_MAX_LENGTH = 120;

/** `numeric` llega como texto desde PostgreSQL; se expone como número. */
export const decimalTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

/**
 * Unidad privada del conjunto ubicada por una agrupación opcional (torre,
 * bloque, manzana...) y su número; los nombres de cada nivel los define el
 * esquema del tenant (`UnitLocationScheme`). Agrupación y unidad forman la
 * estructura del conjunto: solo la registra el SUPERADMIN y es la única fuente
 * de esos valores en toda la plataforma; con ella puede registrar el
 * coeficiente de la unidad y sus parqueaderos (`PropertyParking`). El
 * administrador completa coeficiente, expensa común y ocupación.
 */
@Entity('properties')
@Index(PROPERTY_SECTION_UNIT_UNIQUE, ['tenantId', 'section', 'unit'], {
  unique: true,
  where: '"section" IS NOT NULL',
})
@Index(PROPERTY_UNIT_UNIQUE, ['tenantId', 'unit'], {
  unique: true,
  where: '"section" IS NULL',
})
export class Property extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  /** Agrupación (torre, bloque, manzana...); `null` si el conjunto no agrupa sus unidades. */
  @Column({ type: 'varchar', length: PROPERTY_CODE_MAX_LENGTH, nullable: true })
  section: string | null;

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

  /** Expensa común mensual en pesos enteros; `null` hasta que el administrador la registre. */
  @Column({
    name: 'monthly_fee',
    type: 'numeric',
    precision: MONTHLY_FEE_MAX_DIGITS,
    scale: 0,
    nullable: true,
    transformer: decimalTransformer,
  })
  monthlyFee: number | null;

  @Column({
    type: 'enum',
    enum: PropertyOccupancy,
    enumName: 'property_occupancy',
    nullable: true,
  })
  occupancy: PropertyOccupancy | null;

  /** «Inmobiliaria» del censo: el inmueble lo administra una agencia inmobiliaria. */
  @Column({ name: 'managed_by_agency', type: 'boolean', default: false })
  managedByAgency: boolean;

  /** Nombre de la inmobiliaria; solo si `managedByAgency`. */
  @Column({
    name: 'agency_name',
    type: 'varchar',
    length: AGENCY_NAME_MAX_LENGTH,
    nullable: true,
  })
  agencyName: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
