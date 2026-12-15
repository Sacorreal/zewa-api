import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { MembershipRole } from './membership-role.entity';
import { User } from './user.entity';

/**
 * `SUSPENDED` impide operar sin perder los roles; `REVOKED` finaliza la
 * vinculación con el conjunto (definitivo) y conserva el historial.
 */
export enum MembershipStatus {
  Pending = 'PENDING',
  Active = 'ACTIVE',
  Suspended = 'SUSPENDED',
  Revoked = 'REVOKED',
}

/** Documentos de identidad admitidos en Colombia. */
export enum DocumentType {
  CedulaCiudadania = 'CC',
  CedulaExtranjeria = 'CE',
  TarjetaIdentidad = 'TI',
  Pasaporte = 'PA',
  PermisoProteccionTemporal = 'PPT',
  Nit = 'NIT',
}

export const MEMBER_PROFILE_LIMITS = {
  firstName: 100,
  lastName: 100,
  documentNumber: 30,
  phone: 30,
} as const;

/** Datos personales que cada conjunto registra de sus miembros (no son globales). */
export type MemberProfile = Pick<
  Membership,
  'firstName' | 'lastName' | 'documentType' | 'documentNumber' | 'phone'
> &
  Partial<MemberCensusDetails>;

/**
 * Datos adicionales del censo (formato del conjunto): teléfonos fijo y alterno
 * y fecha de nacimiento. Opcionales en `MemberProfile`: quien no los envía
 * (p. ej. «Roles y responsabilidades») no los sobrescribe.
 */
export type MemberCensusDetails = Pick<
  Membership,
  'landlinePhone' | 'alternatePhone' | 'birthDate'
>;

/**
 * Relación de un usuario con un tenant. Un usuario puede tener varias. Los
 * datos personales viven aquí para que cada conjunto vea solo lo que registró.
 */
@Entity('memberships')
@Unique('UQ_memberships_user_tenant', ['userId', 'tenantId'])
export class Membership extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  @Column({
    type: 'enum',
    enum: MembershipStatus,
    enumName: 'membership_status',
    default: MembershipStatus.Pending,
  })
  status: MembershipStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'activated_at', type: 'timestamptz', nullable: true })
  activatedAt: Date | null;

  @Column({
    name: 'first_name',
    type: 'varchar',
    length: MEMBER_PROFILE_LIMITS.firstName,
    nullable: true,
  })
  firstName: string | null;

  @Column({
    name: 'last_name',
    type: 'varchar',
    length: MEMBER_PROFILE_LIMITS.lastName,
    nullable: true,
  })
  lastName: string | null;

  @Column({
    name: 'document_type',
    type: 'enum',
    enum: DocumentType,
    enumName: 'document_type',
    nullable: true,
  })
  documentType: DocumentType | null;

  @Column({
    name: 'document_number',
    type: 'varchar',
    length: MEMBER_PROFILE_LIMITS.documentNumber,
    nullable: true,
  })
  documentNumber: string | null;

  @Column({
    type: 'varchar',
    length: MEMBER_PROFILE_LIMITS.phone,
    nullable: true,
  })
  phone: string | null;

  /** «Teléfono 1» del censo (fijo u otro); `phone` es el celular. */
  @Column({
    name: 'landline_phone',
    type: 'varchar',
    length: MEMBER_PROFILE_LIMITS.phone,
    nullable: true,
  })
  landlinePhone: string | null;

  /** «Teléfono 2» del censo. */
  @Column({
    name: 'alternate_phone',
    type: 'varchar',
    length: MEMBER_PROFILE_LIMITS.phone,
    nullable: true,
  })
  alternatePhone: string | null;

  /** `AAAA-MM-DD`; la edad se calcula (no se guarda). */
  @Column({ name: 'birth_date', type: 'date', nullable: true })
  birthDate: string | null;

  @OneToMany(() => MembershipRole, (role) => role.membership, {
    cascade: ['insert'],
  })
  roles?: MembershipRole[];
}
