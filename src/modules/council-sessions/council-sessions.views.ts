import type { CouncilRole } from '../council/entities/council-member.entity';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import type {
  ConvocationModality,
  CouncilSessionConvocation,
} from './entities/council-session-convocation.entity';
import {
  type CouncilSessionInvitee,
  InvitationResponse,
} from './entities/council-session-invitee.entity';
import type {
  CouncilSession,
  CouncilSessionKind,
  CouncilSessionStatus,
} from './entities/council-session.entity';

export interface CouncilMinutesNumberingView {
  year: number;
  /** Último consecutivo asignado o reservado (0 si el año no ha empezado). */
  lastNumber: number;
  nextNumber: number;
  /** Código que tendrá la próxima acta, p. ej. `ACTA-CA-2026-001`. */
  nextCode: string;
}

/** Miembro activo del consejo que recibiría la convocatoria. */
export interface ConvocationRecipientView {
  councilMemberId: string;
  memberName: string;
  role: CouncilRole;
}

/** Respuestas de asistencia de una sesión convocada. */
export interface AttendanceTallyView {
  accepted: number;
  declined: number;
  pending: number;
  total: number;
}

export interface CouncilSessionSummaryView {
  id: string;
  heldAt: Date;
  kind: CouncilSessionKind;
  convened: boolean;
  status: CouncilSessionStatus;
  /** Código del acta; `null` hasta que se carga. */
  minutesCode: string | null;
  /** `null` si la sesión no se convocó. */
  attendance: AttendanceTallyView | null;
  createdAt: Date;
}

export interface ConvocationView {
  modality: ConvocationModality;
  location: string | null;
  meetingUrl: string | null;
  purpose: string;
  sentAt: Date;
}

export interface InviteeView {
  id: string;
  councilMemberId: string;
  memberName: string;
  memberEmail: string;
  response: InvitationResponse;
  respondedAt: Date | null;
  comment: string | null;
}

export interface SessionHistoryEntryView {
  id: string;
  action: string;
  actorName: string | null;
  newValues: AuditValues | null;
  createdAt: Date;
}

export interface CouncilSessionDetailView extends CouncilSessionSummaryView {
  convocation: ConvocationView | null;
  invitees: InviteeView[];
  /** Convocatoria de quien consulta, si es uno de los convocados. */
  myInvitee: InviteeView | null;
  /** Si todavía se puede responder la convocatoria (sesión convocada y antes de su hora). */
  attendanceOpen: boolean;
  cancellationReason: string | null;
  cancelledAt: Date | null;
  createdByName: string | null;
  /** Acta cargada (con URL prefirmada), o `null` si todavía no hay. */
  minutes: MinutesView | null;
  /** Si el acta se puede cargar o reemplazar ahora (sesión celebrada y sin enviar a firma). */
  canUploadMinutes: boolean;
  history: SessionHistoryEntryView[];
}

export interface MinutesView {
  code: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: Date | null;
  uploadedByName: string | null;
  url: string;
}

/** URL prefirmada de `PUT` para el acta. */
export interface MinutesUploadTarget {
  uploadUrl: string;
  contentType: string;
}

export interface MinutesUploadResult {
  minutesCode: string;
}

/** Lo que ve el miembro al abrir el enlace de la convocatoria. */
export interface SessionInvitationPreview {
  tenantName: string;
  memberName: string;
  kind: CouncilSessionKind;
  heldAt: Date;
  modality: ConvocationModality;
  location: string | null;
  meetingUrl: string | null;
  purpose: string;
  response: InvitationResponse;
  comment: string | null;
  respondedAt: Date | null;
}

export interface InvitationAnswerResult {
  response: InvitationResponse;
  respondedAt: Date;
}

export function tallyAttendance(
  invitees: readonly Pick<CouncilSessionInvitee, 'response'>[],
): AttendanceTallyView {
  const count = (response: InvitationResponse) =>
    invitees.filter((invitee) => invitee.response === response).length;
  return {
    accepted: count(InvitationResponse.Accepted),
    declined: count(InvitationResponse.Declined),
    pending: count(InvitationResponse.Pending),
    total: invitees.length,
  };
}

export const toSessionSummaryView = (
  session: CouncilSession,
  invitees: readonly CouncilSessionInvitee[],
): CouncilSessionSummaryView => ({
  id: session.id,
  heldAt: session.heldAt,
  kind: session.kind,
  convened: session.convened,
  status: session.status,
  minutesCode: session.minutesCode,
  attendance: session.convened ? tallyAttendance(invitees) : null,
  createdAt: session.createdAt,
});

export const toConvocationView = (
  convocation: CouncilSessionConvocation,
): ConvocationView => ({
  modality: convocation.modality,
  location: convocation.location,
  meetingUrl: convocation.meetingUrl,
  purpose: convocation.purpose,
  sentAt: convocation.sentAt,
});

export const toInviteeView = (invitee: CouncilSessionInvitee): InviteeView => ({
  id: invitee.id,
  councilMemberId: invitee.councilMemberId,
  memberName: invitee.memberName,
  memberEmail: invitee.memberEmail,
  response: invitee.response,
  respondedAt: invitee.respondedAt,
  comment: invitee.comment,
});
