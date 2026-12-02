import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import type { MembershipRoleName } from '../../users/entities/membership-role.entity';
import { Capability } from './capability.entity';
import { Role } from './role.entity';

/** Capacidad que otorga un rol (los permisos efectivos son la unión). */
@Entity('role_capabilities')
export class RoleCapability {
  @PrimaryColumn({ name: 'role_code', type: 'varchar', length: 40 })
  roleCode: MembershipRoleName;

  @PrimaryColumn({ name: 'capability_id', type: 'uuid' })
  capabilityId: string;

  @ManyToOne(() => Role, (role) => role.capabilities, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'role_code',
    foreignKeyConstraintName: 'FK_role_capabilities_role',
  })
  role?: Role;

  @ManyToOne(() => Capability, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'capability_id',
    foreignKeyConstraintName: 'FK_role_capabilities_capability',
  })
  capability?: Capability;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
