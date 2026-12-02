import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { MembershipRoleName } from '../../users/entities/membership-role.entity';
import type { RoleCapability } from './role-capability.entity';

export const ROLE_LIMITS = { name: 80, description: 500 } as const;

/**
 * Catálogo de roles del conjunto. El código es la identidad técnica estable;
 * el nombre y la descripción los edita el SUPERADMIN. Nadie crea ni borra
 * roles: el catálogo es el de la sección 3 del requerimiento ROLES.
 */
@Entity('roles')
export class Role {
  @PrimaryColumn({ type: 'varchar', length: 40 })
  code: MembershipRoleName;

  @Column({ type: 'varchar', length: ROLE_LIMITS.name })
  name: string;

  @Column({ type: 'varchar', length: ROLE_LIMITS.description, default: '' })
  description: string;

  /** Un rol inactivo no otorga capacidades ni se puede asignar. */
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'is_system', type: 'boolean', default: true })
  isSystem: boolean;

  @Column({ name: 'sort_order', type: 'smallint' })
  sortOrder: number;

  @OneToMany('RoleCapability', (grant: RoleCapability) => grant.role)
  capabilities?: RoleCapability[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
