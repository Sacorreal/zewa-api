import { CouncilRole } from '../council/entities/council-member.entity';
import {
  SessionRole,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import {
  type CouncilSession,
  CouncilSessionStatus,
} from './entities/council-session.entity';

export const SIGNER_RULE_MESSAGES = {
  tooFew:
    'Selecciona al menos dos firmantes: el Presidente y el Secretario de la sesión.',
  repeated:
    'Un miembro del consejo aparece más de una vez entre los firmantes.',
  notActive:
    'Solo se pide la firma a miembros del consejo que aceptaron su nombramiento.',
  president:
    'La sesión debe tener exactamente un Presidente entre los firmantes.',
  secretary:
    'La sesión debe tener exactamente un Secretario entre los firmantes.',
  notLoaded:
    'Solo se pide la firma de un acta cargada que aún no se envió a firma.',
  notCollecting: 'El acta de esta sesión no está en recolección de firmas.',
  commentRequired: 'Indica en un comentario por qué no firmas el acta.',
} as const;

export const MIN_SIGNERS = 2;

export interface SignerChoice {
  councilMemberId: string;
  sessionRole: SessionRole;
}

/**
 * Al menos dos firmantes, sin repetidos, todos miembros activos del consejo,
 * exactamente un Presidente y un Secretario y el resto Consejeros (una persona
 * no ocupa dos roles en la misma sesión). Devuelve el motivo del 400, o `null`.
 */
export function signersError(
  signers: readonly SignerChoice[],
  activeMemberIds: ReadonlySet<string>,
): string | null {
  if (signers.length < MIN_SIGNERS) return SIGNER_RULE_MESSAGES.tooFew;
  const ids = signers.map(({ councilMemberId }) => councilMemberId);
  if (new Set(ids).size !== ids.length) return SIGNER_RULE_MESSAGES.repeated;
  if (ids.some((id) => !activeMemberIds.has(id))) {
    return SIGNER_RULE_MESSAGES.notActive;
  }
  const count = (role: SessionRole) =>
    signers.filter(({ sessionRole }) => sessionRole === role).length;
  if (count(SessionRole.President) !== 1) return SIGNER_RULE_MESSAGES.president;
  if (count(SessionRole.Secretary) !== 1) return SIGNER_RULE_MESSAGES.secretary;
  return null;
}

const SUGGESTED_SESSION_ROLE: Record<CouncilRole, SessionRole> = {
  [CouncilRole.President]: SessionRole.President,
  [CouncilRole.Secretary]: SessionRole.Secretary,
  [CouncilRole.Member]: SessionRole.Councillor,
};

/** El cargo permanente es solo una sugerencia del rol en la sesión. */
export const suggestedSessionRole = (role: CouncilRole): SessionRole =>
  SUGGESTED_SESSION_ROLE[role];

/** Quien no firma explica por qué. Devuelve el motivo del 400, o `null`. */
export function signatureAnswerError({
  answer,
  comment,
}: {
  answer: SignerAnswer;
  comment?: string | null;
}): string | null {
  return answer === SignerAnswer.NotSigned && !comment?.trim()
    ? SIGNER_RULE_MESSAGES.commentRequired
    : null;
}

/** Solo un acta cargada (y aún no enviada) se envía a firma. */
export const signatureRequestError = (
  session: Pick<CouncilSession, 'status'>,
): string | null =>
  session.status === CouncilSessionStatus.MinutesLoaded
    ? null
    : SIGNER_RULE_MESSAGES.notLoaded;

export const collectingSignatures = (
  session: Pick<CouncilSession, 'status'>,
): boolean => session.status === CouncilSessionStatus.CollectingSignatures;

export interface SignatureTally {
  signed: number;
  notSigned: number;
  pending: number;
  total: number;
}

export function tallySignatures(
  signers: readonly { answer: SignerAnswer }[],
): SignatureTally {
  const count = (answer: SignerAnswer) =>
    signers.filter((signer) => signer.answer === answer).length;
  return {
    signed: count(SignerAnswer.Signed),
    notSigned: count(SignerAnswer.NotSigned),
    pending: count(SignerAnswer.Pending),
    total: signers.length,
  };
}

/** Todos los firmantes respondieron (firmaron o no): el acta queda lista para cerrarse. */
export const allSignersAnswered = (
  signers: readonly { answer: SignerAnswer }[],
): boolean =>
  signers.length > 0 &&
  signers.every(({ answer }) => answer !== SignerAnswer.Pending);
