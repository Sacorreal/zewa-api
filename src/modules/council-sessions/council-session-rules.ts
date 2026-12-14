import { colombiaDateOf, todayInColombia } from '../../utils/colombia-date';
import { type FileRule, MB, PDF } from '../../utils/files/file-rules';
import { ConvocationModality } from './entities/council-session-convocation.entity';
import {
  type CouncilSession,
  CouncilSessionStatus,
} from './entities/council-session.entity';

export const SESSION_RULE_MESSAGES = {
  pastDate: 'La fecha de la sesión no puede ser anterior a hoy.',
  pastConvocation:
    'Para enviar la convocatoria, la fecha y hora de la sesión deben ser futuras.',
  missingConvocation: 'Completa los datos de la convocatoria.',
  unexpectedConvocation:
    'Solo se registran los datos de la convocatoria si se va a enviar.',
  missingPurpose: 'Indica el objeto de la sesión.',
  missingLocation: 'Indica el lugar de la sesión presencial.',
  missingMeetingUrl: 'Indica el enlace (https://) de la reunión virtual.',
  invalidMeetingUrl:
    'El enlace de la reunión virtual debe empezar por https://.',
  locationOnVirtual: 'Una sesión virtual no lleva lugar.',
  meetingUrlInPerson: 'Una sesión presencial no lleva enlace de reunión.',
  minutesClosed:
    'El acta ya no se puede cargar ni reemplazar: la sesión fue enviada a firma, cerrada o cancelada.',
  minutesBeforeSession:
    'El acta se carga después de celebrada la sesión. Espera a la fecha y hora de la sesión.',
} as const;

/** El acta del Consejo: un PDF legible de hasta 20 MB. */
export const MINUTES_FILE_RULE: FileRule = {
  label: 'Acta',
  maxBytes: 20 * MB,
  format: PDF,
};

/** Estados en los que el acta se carga (o, ya cargada, se reemplaza). */
const MINUTES_OPEN_STATUSES: readonly CouncilSessionStatus[] = [
  CouncilSessionStatus.Convened,
  CouncilSessionStatus.AwaitingMinutes,
  CouncilSessionStatus.MinutesLoaded,
];

export interface ConvocationInput {
  modality: ConvocationModality;
  location?: string | null;
  meetingUrl?: string | null;
  purpose?: string | null;
}

export interface SessionScheduleInput {
  heldAt: Date;
  convene: boolean;
  convocation?: ConvocationInput | null;
}

/**
 * Sin actas históricas: la fecha de la sesión (en Colombia) no puede ser
 * anterior a hoy y, si se convoca, la fecha y hora deben ser futuras.
 */
export function sessionScheduleError(
  { heldAt, convene }: SessionScheduleInput,
  now: Date = new Date(),
): string | null {
  if (colombiaDateOf(heldAt) < todayInColombia(now)) {
    return SESSION_RULE_MESSAGES.pastDate;
  }
  if (convene && heldAt.getTime() <= now.getTime()) {
    return SESSION_RULE_MESSAGES.pastConvocation;
  }
  return null;
}

const isHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/** Presencial exige lugar; virtual, un enlace `https://`; ambas, el objeto. */
export function convocationError(convocation: ConvocationInput): string | null {
  const { modality, location, meetingUrl, purpose } = convocation;
  if (!purpose?.trim()) return SESSION_RULE_MESSAGES.missingPurpose;
  if (modality === ConvocationModality.InPerson) {
    if (!location?.trim()) return SESSION_RULE_MESSAGES.missingLocation;
    if (meetingUrl?.trim()) return SESSION_RULE_MESSAGES.meetingUrlInPerson;
    return null;
  }
  if (!meetingUrl?.trim()) return SESSION_RULE_MESSAGES.missingMeetingUrl;
  if (!isHttpsUrl(meetingUrl.trim())) {
    return SESSION_RULE_MESSAGES.invalidMeetingUrl;
  }
  if (location?.trim()) return SESSION_RULE_MESSAGES.locationOnVirtual;
  return null;
}

/** Primer error de una nueva sesión (fecha y convocatoria), o `null`. */
export function newSessionError(
  input: SessionScheduleInput,
  now: Date = new Date(),
): string | null {
  const { convene, convocation } = input;
  if (convene && !convocation) return SESSION_RULE_MESSAGES.missingConvocation;
  if (!convene && convocation) {
    return SESSION_RULE_MESSAGES.unexpectedConvocation;
  }
  return (
    sessionScheduleError(input, now) ??
    (convocation ? convocationError(convocation) : null)
  );
}

/** Solo una sesión convocada recibe respuestas, reenvíos y cancelación. */
export const acceptsAttendance = (session: CouncilSession): boolean =>
  session.status === CouncilSessionStatus.Convened;

/** La respuesta de asistencia se puede dar o cambiar hasta la hora de la sesión. */
export const attendanceOpen = (
  session: CouncilSession,
  now: Date = new Date(),
): boolean =>
  acceptsAttendance(session) && now.getTime() < session.heldAt.getTime();

/**
 * El acta se carga después de celebrada la sesión y se reemplaza hasta
 * enviarla a firma. Devuelve el motivo del 409, o `null`.
 */
export function minutesUploadError(
  session: Pick<CouncilSession, 'status' | 'heldAt'>,
  now: Date = new Date(),
): string | null {
  if (!MINUTES_OPEN_STATUSES.includes(session.status)) {
    return SESSION_RULE_MESSAGES.minutesClosed;
  }
  if (now.getTime() < session.heldAt.getTime()) {
    return SESSION_RULE_MESSAGES.minutesBeforeSession;
  }
  return null;
}
