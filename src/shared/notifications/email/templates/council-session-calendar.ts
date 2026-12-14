import {
  buildCalendarInvite,
  calendarContentType,
  type CalendarMethod,
} from '../../../../utils/calendar/calendar-invite';
import type { AppEventPayload } from '../../../events';
import type { EmailAttachment } from '../contracts/email.types';
import { sessionTitle } from './council-session-formatters';

/** Duración por defecto de una sesión del Consejo en la invitación de calendario. */
export const COUNCIL_SESSION_DEFAULT_DURATION_MINUTES = 120;

/** La convocatoria publica el evento; la cancelación, con secuencia mayor, lo retira. */
const SEQUENCE_BY_METHOD: Record<CalendarMethod, number> = {
  REQUEST: 0,
  CANCEL: 1,
};

const FILE_NAME_BY_METHOD: Record<CalendarMethod, string> = {
  REQUEST: 'convocatoria.ics',
  CANCEL: 'cancelacion.ics',
};

type ConvenedPayload = AppEventPayload<'council-session.convened'>;
type CancelledPayload = AppEventPayload<'council-session.cancelled'>;

/** Remitente del evento: el conjunto con su correo de contacto (o el de envío). */
export interface CalendarOrganizer {
  tenantName: string;
  email: string;
}

/** `.ics` adjunto a la convocatoria o a su cancelación (mismo UID). */
export function councilSessionCalendarAttachment(
  payload: ConvenedPayload | CancelledPayload,
  method: CalendarMethod,
  organizer: CalendarOrganizer,
): EmailAttachment {
  const details: Partial<ConvenedPayload> = 'purpose' in payload ? payload : {};
  const ics = buildCalendarInvite({
    uid: payload.calendarUid,
    method,
    sequence: SEQUENCE_BY_METHOD[method],
    start: payload.heldAt,
    durationMinutes: COUNCIL_SESSION_DEFAULT_DURATION_MINUTES,
    summary: sessionTitle(payload.kind, organizer.tenantName),
    description: details.purpose ? `Objeto: ${details.purpose}` : null,
    location: details.location ?? details.meetingUrl ?? null,
    url: details.meetingUrl ?? null,
    organizer: { name: organizer.tenantName, email: organizer.email },
    attendee: { name: payload.memberName, email: payload.email },
  });
  return {
    filename: FILE_NAME_BY_METHOD[method],
    content: Buffer.from(ics, 'utf8'),
    contentType: calendarContentType(method),
  };
}
