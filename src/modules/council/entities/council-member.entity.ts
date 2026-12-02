import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { Membership } from '../../users/entities/membership.entity';
import { User } from '../../users/entities/user.entity';

export enum CouncilRole {
  President = 'PRESIDENTE',
  Secretary = 'SECRETARIO',
  Member = 'MIEMBRO',
}

/** Roles con un único cupo en el consejo (pendiente o vigente). */
export const SINGLE_SEAT_ROLES: readonly CouncilRole[] = [
  CouncilRole.President,
  CouncilRole.Secretary,
];

/**
 * `PENDING` y `ACTIVE` ocupan cupo; los demás son históricos e inmutables.
 * «Vencido» no se guarda: es un `PENDING` con el enlace expirado.
 */
export enum CouncilMemberStatus {
  Pending = 'PENDING',
  Active = 'ACTIVE',
  Declined = 'DECLINED',
  Removed = 'REMOVED',
}

export const SEATED_STATUSES: readonly CouncilMemberStatus[] = [
  CouncilMemberStatus.Pending,
  CouncilMemberStatus.Active,
];

export const COUNCIL_MEMBERSHIP_UNIQUE = 'UQ_council_members_membership';
export const COUNCIL_SINGLE_ROLE_UNIQUE = 'UQ_council_members_single_role';

export const COUNCIL_TOKEN_UNIQUE = 'UQ_council_members_token_hash';

export const COUNCIL_MEMBER_LIMITS = { name: 201, email: 254 } as const;

/**
 * Nombramiento de un propietario en el consejo de administración. Nunca se
 * borra: retirarlo lo deja en `REMOVED` para conservar el historial. Nombre y
 * correo se copian al nombrar, para que el historial sobreviva al censo.
 */
@Entity('council_members')
@Index(COUNCIL_MEMBERSHIP_UNIQUE, ['tenantId', 'membershipId'], {
  unique: true,
  where: `"status" IN ('PENDING', 'ACTIVE')`,
})
@Index(COUNCIL_SINGLE_ROLE_UNIQUE, ['tenantId', 'role'], {
  unique: true,
  where: `"role" IN ('PRESIDENTE', 'SECRETARIO') AND "status" IN ('PENDING', 'ACTIVE')`,
})
@Index(COUNCIL_TOKEN_UNIQUE, ['tokenHash'], {
  unique: true,
  where: `"token_hash" IS NOT NULL`,
})
export class CouncilMember extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_council_members_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_council_members_property',
  })
  property?: Property;

  /** `null` si la persona salió del censo después de su nombramiento. */
  @Column({ name: 'membership_id', type: 'uuid', nullable: true })
  membershipId: string | null;

  @ManyToOne(() => Membership, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'membership_id',
    foreignKeyConstraintName: 'FK_council_members_membership',
  })
  membership?: Membership | null;

  @Column({
    name: 'member_name',
    type: 'varchar',
    length: COUNCIL_MEMBER_LIMITS.name,
  })
  memberName: string;

  @Column({
    name: 'member_email',
    type: 'varchar',
    length: COUNCIL_MEMBER_LIMITS.email,
  })
  memberEmail: string;

  @Column({ type: 'enum', enum: CouncilRole, enumName: 'council_role' })
  role: CouncilRole;

  @Column({
    type: 'enum',
    enum: CouncilMemberStatus,
    enumName: 'council_member_status',
    default: CouncilMemberStatus.Pending,
  })
  status: CouncilMemberStatus;

  /** SHA-256 del enlace de aceptación vigente; `null` una vez respondido o retirado. */
  @Column({ name: 'token_hash', type: 'varchar', length: 64, nullable: true })
  tokenHash: string | null;

  @Column({ name: 'token_expires_at', type: 'timestamptz', nullable: true })
  tokenExpiresAt: Date | null;

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null;

  @Column({ name: 'removed_at', type: 'timestamptz', nullable: true })
  removedAt: Date | null;

  /** Inicio del periodo: el día en que la persona acepta el nombramiento. */
  @Column({ name: 'term_starts_on', type: 'date', nullable: true })
  termStartsOn: string | null;

  /** Fin del periodo (inclusivo); `null` si el nombramiento no tiene término. */
  @Column({ name: 'term_ends_on', type: 'date', nullable: true })
  termEndsOn: string | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'FK_council_members_created_by',
  })
  createdBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
