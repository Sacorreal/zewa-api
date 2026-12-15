import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { PARKINGS_PER_UNIT } from '../parkings-per-unit';
import { User } from '../../users/entities/user.entity';
import {
  UNIT_LOCATION_LABEL_LENGTH,
  type UnitLocationScheme,
} from '../unit-location-scheme';

export enum TenantStatus {
  PendingActivation = 'PENDING_ACTIVATION',
  Active = 'ACTIVE',
  Suspended = 'SUSPENDED',
}

export const TENANT_TAX_ID_UNIQUE = 'UQ_tenants_tax_id';
export const TENANT_CODE_UNIQUE = 'UQ_tenants_code';
export const TENANT_CODE_MAX_LENGTH = 10;

/** Longitudes máximas de los datos básicos del conjunto (columna y DTO). */
export const TENANT_PROFILE_LIMITS = {
  name: 150,
  address: 200,
  city: 100,
  phone: 30,
  contactEmail: 254,
} as const;

/**
 * Conjunto residencial cliente de ZEWA y su espacio de operación aislado.
 * Nunca se elimina físicamente: se suspende.
 */
@Entity('tenants')
@Unique(TENANT_TAX_ID_UNIQUE, ['taxId'])
@Index(TENANT_CODE_UNIQUE, ['code'], {
  unique: true,
  where: '"code" IS NOT NULL',
})
export class Tenant {
  /** Lo genera la aplicación para poder ubicar el logo antes de persistir. */
  @PrimaryColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: TENANT_PROFILE_LIMITS.name })
  name: string;

  /** NIT normalizado `<base>-<dv>`. */
  @Column({ name: 'tax_id', type: 'varchar', length: 30 })
  taxId: string;

  /**
   * Sigla del conjunto (NDP) que encabeza el código de sus procesos. La asigna
   * el SUPERADMIN; los conjuntos registrados antes de existir pueden no tenerla.
   */
  @Column({ type: 'varchar', length: TENANT_CODE_MAX_LENGTH, nullable: true })
  code: string | null;

  /**
   * Nombre de la agrupación de las unidades (Torre, Bloque, Manzana...);
   * `null` si el conjunto no las agrupa. Ver `UnitLocationScheme`.
   */
  @Column({
    name: 'unit_section_label',
    type: 'varchar',
    length: UNIT_LOCATION_LABEL_LENGTH.max,
    nullable: true,
  })
  unitSectionLabel: string | null;

  /** Nombre de la unidad privada (Apartamento, Casa, Local...). */
  @Column({
    name: 'unit_label',
    type: 'varchar',
    length: UNIT_LOCATION_LABEL_LENGTH.max,
    default: 'Apartamento',
  })
  unitLabel: string;

  /** Máximo de parqueaderos privados por unidad (`PARKINGS_PER_UNIT`); define las columnas del CSV de estructura. */
  @Column({
    name: 'parkings_per_unit',
    type: 'smallint',
    default: PARKINGS_PER_UNIT.default,
  })
  parkingsPerUnit: number;

  /** Key del logo en el storage (categoría `branding`, visibilidad pública). */
  @Column({ name: 'logo_key', type: 'text', nullable: true })
  logoKey: string | null;

  @Column({
    type: 'varchar',
    length: TENANT_PROFILE_LIMITS.address,
    nullable: true,
  })
  address: string | null;

  @Column({
    type: 'varchar',
    length: TENANT_PROFILE_LIMITS.city,
    nullable: true,
  })
  city: string | null;

  @Column({
    type: 'varchar',
    length: TENANT_PROFILE_LIMITS.phone,
    nullable: true,
  })
  phone: string | null;

  @Column({
    name: 'contact_email',
    type: 'varchar',
    length: TENANT_PROFILE_LIMITS.contactEmail,
    nullable: true,
  })
  contactEmail: string | null;

  @Index()
  @Column({
    type: 'enum',
    enum: TenantStatus,
    enumName: 'tenant_status',
    default: TenantStatus.PendingActivation,
  })
  status: TenantStatus;

  @Index()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'activated_at', type: 'timestamptz', nullable: true })
  activatedAt: Date | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdBy?: User;
}

export const locationSchemeOf = ({
  unitSectionLabel,
  unitLabel,
}: Pick<Tenant, 'unitSectionLabel' | 'unitLabel'>): UnitLocationScheme => ({
  sectionLabel: unitSectionLabel,
  unitLabel,
});
