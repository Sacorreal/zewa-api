import { buildUrl } from '../../../../utils/url';
import type { TenantEmailTemplate } from '../contracts/email-template';
import {
  describeModality,
  describeSessionKind,
} from './council-session-formatters';
import { formatLongDate, formatTime } from './email-formatters';
import {
  button,
  composeTenantEmail,
  type EmailBlock,
  field,
  paragraph,
} from './email-layout';

/** Ruta del frontend donde el miembro responde la convocatoria. */
export const COUNCIL_SESSION_INVITATION_PATH = '/consejo/convocatoria';

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

export const councilSessionConvenedTemplate: TenantEmailTemplate<
  'council-session.convened'
> = (payload, context) => {
  const { memberName, kind, heldAt, modality, location, meetingUrl, purpose } =
    payload;
  const tenantName = context.tenant.name;
  const answerUrl = (respuesta: 'ACCEPTED' | 'DECLINED') =>
    buildUrl(context.appWebUrl, COUNCIL_SESSION_INVITATION_PATH, {
      token: payload.responseToken,
      respuesta,
    });
  const place: EmailBlock[] =
    modality === 'VIRTUAL' && meetingUrl
      ? [field('Enlace de la reunión', meetingUrl)]
      : [field('Lugar', location ?? '')];

  return composeTenantEmail(
    {
      subject: `Convocatoria a ${describeSessionKind(kind)} – ${formatLongDate(heldAt)}`,
      title: `Convocatoria a ${describeSessionKind(kind)}`,
      blocks: [
        paragraph(`Hola, ${memberName}:`),
        paragraph(
          `Como miembro del Consejo de administración de ${tenantName}, quedas convocado a la ${describeSessionKind(kind)}.`,
        ),
        field('Tipo de sesión', capitalize(describeSessionKind(kind))),
        field('Fecha', formatLongDate(heldAt)),
        field('Hora', formatTime(heldAt)),
        field('Modalidad', describeModality(modality)),
        ...place,
        field('Objeto de la sesión', purpose),
        paragraph(
          'Confirma tu asistencia con uno de los botones. Puedes cambiar tu respuesta desde el mismo enlace hasta la hora de la sesión.',
        ),
        button('Asistiré', answerUrl('ACCEPTED')),
        button('No asistiré', answerUrl('DECLINED')),
        paragraph(
          'Adjuntamos la invitación de calendario (convocatoria.ics) para que agregues la sesión a tu agenda.',
        ),
      ],
    },
    context,
  );
};

export const councilSessionCancelledTemplate: TenantEmailTemplate<
  'council-session.cancelled'
> = ({ memberName, kind, heldAt, reason }, context) => {
  const tenantName = context.tenant.name;
  return composeTenantEmail(
    {
      subject: `Cancelación de la ${describeSessionKind(kind)} – ${formatLongDate(heldAt)}`,
      title: `Se canceló la ${describeSessionKind(kind)}`,
      blocks: [
        paragraph(`Hola, ${memberName}:`),
        paragraph(
          `La ${describeSessionKind(kind)} de ${tenantName}, convocada para el ${formatLongDate(heldAt)} a las ${formatTime(heldAt)}, fue cancelada.`,
        ),
        field('Motivo', reason),
        paragraph(
          'El enlace para responder la convocatoria ya no es válido. Adjuntamos la cancelación (cancelacion.ics) para retirar la sesión de tu agenda.',
        ),
      ],
    },
    context,
  );
};
