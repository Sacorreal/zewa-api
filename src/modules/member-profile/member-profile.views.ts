import type { CouncilRole } from '../council/entities/council-member.entity';
import type { MembershipRoleName } from '../users/entities/membership-role.entity';
import type { DocumentType } from '../users/entities/membership.entity';

export interface CouncilSeatView {
  role: CouncilRole;
  termStartsOn: string | null;
  termEndsOn: string | null;
}

/** Perfil de la persona de la sesión en el conjunto (solo edita el teléfono). */
export interface MemberProfileView {
  firstName: string | null;
  lastName: string | null;
  documentType: DocumentType | null;
  documentNumber: string | null;
  email: string;
  phone: string | null;
  roles: MembershipRoleName[];
  councilSeat: CouncilSeatView | null;
  hasSignature: boolean;
}
