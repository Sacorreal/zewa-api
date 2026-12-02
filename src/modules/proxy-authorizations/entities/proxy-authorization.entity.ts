import {
  Check,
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

/** Alcance de la representación. `GENERAL` cubre cualquier trámite del inmueble. */
export enum ProxyAuthorizationScope {
  AssemblyRepresentation = 'ASSEMBLY_REPRESENTATION',
  AdministrativeProcedures = 'ADMINISTRATIVE_PROCEDURES',
  General = 'GENERAL',
}

export enum ProxyAuthorizationStatus {
  Active = 'ACTIVE',
  Revoked = 'REVOKED',
}

export const PROXY_AUTHORIZATION_LIMITS = {
  ownerName: 201,
  scopeDetails: 500,
  documentName: 255,
  reason: 500,
} as const;

/**
 * Autorización de un propietario para que otra persona lo represente
 * respecto de un inmueble, con su documento y su vigencia. Respaldan el rol
 * APODERADO. Nunca se borran; revocarlas las deja en el historial.
 */
@Entity('proxy_authorizations')
@Check('CHK_proxy_authorizations_period', `"valid_until" >= "valid_from"`)
@Index('IDX_proxy_authorizations_attorney', [
  'tenantId',
  'attorneyMembershipId',
])
@Index('IDX_proxy_authorizations_property', ['tenantId', 'propertyId'])
export class ProxyAuthorization extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_proxy_authorizations_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'attorney_membership_id', type: 'uuid' })
  attorneyMembershipId: string;

  @ManyToOne(() => Membership, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'attorney_membership_id',
    foreignKeyConstraintName: 'FK_proxy_authorizations_attorney',
  })
  attorney?: Membership;

  /** `null` si el propietario salió del censo; queda su nombre copiado. */
  @Column({ name: 'owner_membership_id', type: 'uuid', nullable: true })
  ownerMembershipId: string | null;

  @ManyToOne(() => Membership, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'owner_membership_id',
    foreignKeyConstraintName: 'FK_proxy_authorizations_owner',
  })
  owner?: Membership | null;

  @Column({
    name: 'owner_name',
    type: 'varchar',
    length: PROXY_AUTHORIZATION_LIMITS.ownerName,
  })
  ownerName: string;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_proxy_authorizations_property',
  })
  property?: Property;

  @Column({
    type: 'enum',
    enum: ProxyAuthorizationScope,
    enumName: 'proxy_authorization_scope',
  })
  scope: ProxyAuthorizationScope;

  @Column({
    name: 'scope_details',
    type: 'varchar',
    length: PROXY_AUTHORIZATION_LIMITS.scopeDetails,
    nullable: true,
  })
  scopeDetails: string | null;

  @Column({ name: 'document_key', type: 'text' })
  documentKey: string;

  @Column({
    name: 'document_name',
    type: 'varchar',
    length: PROXY_AUTHORIZATION_LIMITS.documentName,
  })
  documentName: string;

  @Column({ name: 'valid_from', type: 'date' })
  validFrom: string;

  @Column({ name: 'valid_until', type: 'date' })
  validUntil: string;

  @Column({
    type: 'enum',
    enum: ProxyAuthorizationStatus,
    enumName: 'proxy_authorization_status',
    default: ProxyAuthorizationStatus.Active,
  })
  status: ProxyAuthorizationStatus;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'FK_proxy_authorizations_created_by',
  })
  createdBy?: User;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revoked_by', type: 'uuid', nullable: true })
  revokedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'revoked_by',
    foreignKeyConstraintName: 'FK_proxy_authorizations_revoked_by',
  })
  revokedBy?: User | null;

  @Column({
    name: 'revocation_reason',
    type: 'varchar',
    length: PROXY_AUTHORIZATION_LIMITS.reason,
    nullable: true,
  })
  revocationReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
