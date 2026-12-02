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
import type { Role } from '../../authorization/entities/role.entity';
import type { Membership } from './membership.entity';
import { User } from './user.entity';

/**
 * Catálogo de roles dentro de un conjunto (requerimiento ROLES, sección 3).
 * Los códigos son estables; el nombre visible se edita en la tabla `roles`.
 * SUPERADMIN no pertenece aquí.
 */
export enum MembershipRoleName {
  Administrador = 'ADMINISTRADOR',
  Contador = 'CONTADOR',
  RevisorFiscal = 'REVISOR_FISCAL',
  Proveedor = 'PROVEEDOR',
  Operador = 'OPERADOR',
  Residente = 'RESIDENTE',
  Propietario = 'PROPIETARIO',
  Apoderado = 'APODERADO',
  ConsejoAdministracion = 'CONSEJO_ADMINISTRACION',
  ComiteConvivencia = 'COMITE_CONVIVENCIA',
}

/** Roles con los que una persona entra por el acceso de personas (correo + contraseña). */
export const PERSON_ROLES: readonly MembershipRoleName[] = Object.values(
  MembershipRoleName,
).filter((role) => role !== MembershipRoleName.Administrador);

/** Revocar es lógico: la fila queda en el historial. */
export enum RoleAssignmentStatus {
  Active = 'ACTIVE',
  Revoked = 'REVOKED',
}

export const ACTIVE_ROLE_ASSIGNMENT_UNIQUE = 'UQ_membership_roles_active';

export const ROLE_ASSIGNMENT_LIMITS = { notes: 500, reason: 500 } as const;

/** Fecha de hoy en Colombia calculada por PostgreSQL. */
export const COLOMBIA_TODAY_SQL = `(now() AT TIME ZONE 'America/Bogota')::date`;

/**
 * Asignación de un rol a una membresía, con vigencia (`starts_on` y
 * `ends_on` inclusivos, en fechas de Colombia). Solo puede haber una ACTIVE
 * por rol y membresía; las revocadas quedan como historial.
 */
@Entity('membership_roles')
@Check(
  'CHK_membership_roles_period',
  `"ends_on" IS NULL OR "ends_on" >= "starts_on"`,
)
@Index('IDX_membership_roles_role', ['role'])
@Index(ACTIVE_ROLE_ASSIGNMENT_UNIQUE, ['membershipId', 'role'], {
  unique: true,
  where: `"status" = 'ACTIVE'`,
})
export class MembershipRole {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'membership_id', type: 'uuid' })
  membershipId: string;

  @ManyToOne('Membership', (membership: Membership) => membership.roles, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'membership_id' })
  membership?: Membership;

  @Column({ type: 'varchar', length: 40 })
  role: MembershipRoleName;

  @ManyToOne('Role', { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'role',
    foreignKeyConstraintName: 'FK_membership_roles_role',
  })
  catalogRole?: Role;

  @Column({
    type: 'enum',
    enum: RoleAssignmentStatus,
    enumName: 'role_assignment_status',
    default: RoleAssignmentStatus.Active,
  })
  status: RoleAssignmentStatus;

  /** Por defecto, hoy en Colombia. */
  @Column({
    name: 'starts_on',
    type: 'date',
    default: () => COLOMBIA_TODAY_SQL,
  })
  startsOn: string;

  @Column({ name: 'ends_on', type: 'date', nullable: true })
  endsOn: string | null;

  @Column({
    type: 'varchar',
    length: ROLE_ASSIGNMENT_LIMITS.notes,
    nullable: true,
  })
  notes: string | null;

  /** `null` si lo otorgó el sistema (censo, aceptación de un nombramiento). */
  @Column({ name: 'assigned_by', type: 'uuid', nullable: true })
  assignedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'assigned_by',
    foreignKeyConstraintName: 'FK_membership_roles_assigned_by',
  })
  assignedBy?: User | null;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revoked_by', type: 'uuid', nullable: true })
  revokedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'revoked_by',
    foreignKeyConstraintName: 'FK_membership_roles_revoked_by',
  })
  revokedBy?: User | null;

  @Column({
    name: 'revocation_reason',
    type: 'varchar',
    length: ROLE_ASSIGNMENT_LIMITS.reason,
    nullable: true,
  })
  revocationReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
