import type {
  RoleComplementKind,
  RoleManager,
} from '../authorization/role-catalog';
import type { MembershipRoleName } from '../users/entities/membership-role.entity';

export interface RoleView {
  code: MembershipRoleName;
  name: string;
  description: string;
  isActive: boolean;
  isSystem: boolean;
  complement: RoleComplementKind;
  managedBy: RoleManager;
  capabilityCount: number;
  /** Asignaciones vigentes hoy, en todos los conjuntos. */
  activeAssignments: number;
  updatedAt: Date;
}

export interface RoleDetailView extends RoleView {
  capabilityIds: string[];
}

export interface CapabilityView {
  id: string;
  key: string;
  domain: string;
  name: string;
  description: string;
  isSystem: boolean;
  /** Roles que la otorgan. */
  roles: MembershipRoleName[];
  createdAt: Date;
  updatedAt: Date;
}
