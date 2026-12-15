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
  CouncilSessionSigner,
  SessionRole,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import type {
  CouncilSession,
  CouncilSessionKind,
  CouncilSessionStatus,
} from './entities/council-session.entity';
import { type SignatureTally, tallySignatures } from './signers-rules';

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
  /** `null` hasta que el acta se envía a firma. */
  signatures: SignatureTally | null;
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
  /** Firmantes del acta y su respuesta (vacío hasta enviarla a firma). */
  signers: SignerView[];
  /** Solicitud de firma de quien consulta, si es uno de los firmantes. */
  mySigner: SignerView | null;
  /** Si el acta se puede enviar a firma ahora (cargada y sin enviar). */
  canRequestSignatures: boolean;
  /** Fecha de cierre (cuando respondió el último firmante). */
  closedAt: Date | null;
  /** Acta firmada (acta + hoja de firmas) con URL prefirmada; `null` hasta el cierre. */
  signedMinutes: SignedMinutesView | null;
  history: SessionHistoryEntryView[];
}

/** Firmante tal como lo ve el consejo: sin la evidencia técnica (IP, navegador ni keys). */
export interface SignerView {
  id: string;
  councilMemberId: string;
  memberName: string;
  memberEmail: string;
  sessionRole: SessionRole;
  answer: SignerAnswer;
  comment: string | null;
  answeredAt: Date | null;
  /** Si firmó con la imagen de su firma registrada. */
  withSignatureImage: boolean;
}

/** Miembro activo del consejo que se puede incluir entre los firmantes. */
export interface SignatureCandidateView {
  councilMemberId: string;
  memberName: string;
  memberEmail: string;
  permanentRole: CouncilRole;
  suggestedSessionRole: SessionRole;
  /** Respuesta a la convocatoria; `null` si la sesión no se convocó o no lo incluyó. */
  attendance: InvitationResponse | null;
  /** Se marca por defecto: asistió o, sin convocatoria, todos. */
  preselected: boolean;
  hasActiveAccount: boolean;
  hasSignature: boolean;
}

/** Lo que ve el firmante al abrir el enlace del correo. */
export interface MinutesSignaturePreview {
  tenantName: string;
  memberName: string;
  sessionRole: SessionRole;
  kind: CouncilSessionKind;
  heldAt: Date;
  minutesCode: string;
  minutesFileName: string;
  /** URL prefirmada temporal del acta. */
  minutesUrl: string;
  minutesSha256: string;
  hasSignature: boolean;
  /** Vista previa de la firma registrada, o `null` si no la hay. */
  signaturePreviewUrl: string | null;
  answer: SignerAnswer;
  comment: string | null;
  answeredAt: Date | null;
  expiresAt: Date | null;
}

export interface SignatureAnswerResult {
  answer: SignerAnswer;
  answeredAt: Date;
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

export interface SignedMinutesView {
  fileName: string;
  sizeBytes: number;
  sha256: string;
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
  signers: readonly CouncilSessionSigner[],
): CouncilSessionSummaryView => ({
  id: session.id,
  heldAt: session.heldAt,
  kind: session.kind,
  convened: session.convened,
  status: session.status,
  minutesCode: session.minutesCode,
  attendance: session.convened ? tallyAttendance(invitees) : null,
  signatures: signers.length ? tallySignatures(signers) : null,
  createdAt: session.createdAt,
});

export const toSignerView = (signer: CouncilSessionSigner): SignerView => ({
  id: signer.id,
  councilMemberId: signer.councilMemberId,
  memberName: signer.memberName,
  memberEmail: signer.memberEmail,
  sessionRole: signer.sessionRole,
  answer: signer.answer,
  comment: signer.comment,
  answeredAt: signer.answeredAt,
  withSignatureImage: signer.signatureImageKey !== null,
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
