import type {
  RoleComplementKind,
  RoleManager,
} from '../authorization/role-catalog';
import type { CouncilMemberDisplayStatus } from '../council/council-member-rules';
import type { CouncilRole } from '../council/entities/council-member.entity';
import type {
  OccupantStatus,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import type { ProxyAuthorizationView } from '../proxy-authorizations/proxy-authorizations.views';
import type { MembershipRoleName } from '../users/entities/membership-role.entity';
import type {
  DocumentType,
  MembershipStatus,
} from '../users/entities/membership.entity';
import type { RoleAssignmentDisplayStatus } from '../users/role-assignment-rules';
import type { CounterpartyType } from './entities/role-assignment-contract.entity';

export interface MemberSummaryView {
  id: string;
  userId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  documentType: DocumentType | null;
  documentNumber: string | null;
  phone: string | null;
  status: MembershipStatus;
  /** Roles vigentes hoy. */
  roles: MembershipRoleName[];
  createdAt: Date;
}

interface UserRef {
  id: string;
  email: string;
}

export interface RoleContractView {
  counterpartyType: CounterpartyType;
  counterpartyName: string;
  counterpartyTaxId: string | null;
  subject: string;
  contractReference: string | null;
  documentName: string | null;
  documentUrl: string | null;
}

export interface RoleAssignmentView {
  id: string;
  role: MembershipRoleName;
  status: RoleAssignmentDisplayStatus;
  startsOn: string;
  endsOn: string | null;
  notes: string | null;
  complement: RoleComplementKind;
  managedBy: RoleManager;
  assignedBy: UserRef | null;
  createdAt: Date;
  revokedAt: Date | null;
  revokedBy: UserRef | null;
  revocationReason: string | null;
  contract: RoleContractView | null;
}

export interface OccupancyComplementView {
  occupantId: string;
  relation: PropertyRelation;
  status: OccupantStatus;
  property: {
    id: string;
    section: string | null;
    unit: string;
    coefficient: number | null;
  };
}

export interface CouncilSeatComplementView {
  id: string;
  role: CouncilRole;
  status: CouncilMemberDisplayStatus;
  termStartsOn: string | null;
  termEndsOn: string | null;
  property: { id: string; section: string | null; unit: string };
}

export interface MemberDetailView extends MemberSummaryView {
  /** La persona es quien consulta: no puede gestionar sus propios roles. */
  self: boolean;
  /** Vigentes y programadas primero; luego el historial, del más reciente al más antiguo. */
  assignments: RoleAssignmentView[];
  complements: {
    occupancies: OccupancyComplementView[];
    councilSeats: CouncilSeatComplementView[];
    proxyAuthorizations: ProxyAuthorizationView[];
  };
}
