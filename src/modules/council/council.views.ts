import type { OccupantStatus } from '../properties/entities/property-occupant.entity';
import type { Property } from '../properties/entities/property.entity';
import type { CouncilAccountStatus } from './council-member-account';
import {
  type CouncilMemberDisplayStatus,
  displayStatus,
} from './council-member-rules';
import type {
  CouncilMember,
  CouncilRole,
} from './entities/council-member.entity';

interface PropertyRef {
  id: string;
  section: string | null;
  unit: string;
}

export interface CouncilMemberView {
  id: string;
  role: CouncilRole;
  status: CouncilMemberDisplayStatus;
  memberName: string;
  memberEmail: string;
  property: PropertyRef;
  acceptanceExpiresAt: Date | null;
  respondedAt: Date | null;
  removedAt: Date | null;
  termStartsOn: string | null;
  termEndsOn: string | null;
  /** Cuenta de la persona en la plataforma; `null` si ya no está vinculada al censo. */
  accountStatus: CouncilAccountStatus | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Propietario de un inmueble que se puede nombrar en el consejo. */
export interface CouncilCandidateView {
  occupantId: string;
  name: string;
  email: string;
  censusStatus: OccupantStatus;
  /** Nombramiento vigente o pendiente de la persona (en cualquier inmueble). */
  appointment: Pick<CouncilMemberView, 'id' | 'role' | 'status'> | null;
}

/** Lo que ve el propietario al abrir el enlace del correo. */
export interface CouncilAcceptancePreview {
  tenantName: string;
  memberName: string;
  role: CouncilRole;
  /** Ubicación ya nombrada según el esquema del conjunto («Manzana 3 - Casa 12»). */
  propertyLabel: string;
  expiresAt: Date | null;
}

export interface CouncilAcceptanceResult {
  status: CouncilMemberDisplayStatus;
}

const toPropertyRef = ({ id, section, unit }: Property): PropertyRef => ({
  id,
  section,
  unit,
});

export function toCouncilMemberView(
  member: CouncilMember,
  accountStatus: CouncilAccountStatus | null = null,
): CouncilMemberView {
  if (!member.property) {
    throw new Error('toCouncilMemberView requiere el inmueble.');
  }
  return {
    id: member.id,
    role: member.role,
    status: displayStatus(member),
    memberName: member.memberName,
    memberEmail: member.memberEmail,
    property: toPropertyRef(member.property),
    acceptanceExpiresAt: member.tokenExpiresAt,
    respondedAt: member.respondedAt,
    removedAt: member.removedAt,
    termStartsOn: member.termStartsOn,
    termEndsOn: member.termEndsOn,
    accountStatus,
    createdAt: member.createdAt,
    updatedAt: member.updatedAt,
  };
}

/** Configuración del consejo; `updatedAt` es `null` si nunca se ha guardado. */
export interface CouncilSettingsView {
  /** Correo colectivo al que se notifica al consejo como órgano. */
  notificationEmail: string | null;
  updatedAt: Date | null;
}
