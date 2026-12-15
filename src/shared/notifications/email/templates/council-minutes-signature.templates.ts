import { buildUrl } from '../../../../utils/url';
import type {
  CouncilSessionRoleValue,
  CouncilSignatureAnswerValue,
} from '../../../events/contracts/app-event-map';
import type { TenantEmailTemplate } from '../contracts/email-template';
import { residentLoginUrl } from './app-links';
import { describeSessionKind } from './council-session-formatters';
import { formatDateTime, formatLongDate } from './email-formatters';
import { button, composeTenantEmail, field, paragraph } from './email-layout';

/** Ruta del frontend donde el firmante responde la solicitud de firma. */
export const COUNCIL_MINUTES_SIGNATURE_PATH = '/consejo/firma';

const SESSION_ROLE_LABELS: Record<CouncilSessionRoleValue, string> = {
  PRESIDENTE: 'Presidente',
  SECRETARIO: 'Secretario',
  CONSEJERO: 'Consejero',
};

const ANSWER_LABELS: Record<CouncilSignatureAnswerValue, string> = {
  SIGNED: 'Firmó',
  NOT_SIGNED: 'No firmó',
};

export const describeSessionRole = (role: CouncilSessionRoleValue): string =>
  SESSION_ROLE_LABELS[role];

export const councilMinutesSignatureRequestedTemplate: TenantEmailTemplate<
  'council-session.signature-requested'
> = (payload, context) => {
  const { memberName, kind, heldAt, minutesCode, sessionRole, expiresAt } =
    payload;
  const signUrl = buildUrl(context.appWebUrl, COUNCIL_MINUTES_SIGNATURE_PATH, {
    token: payload.signatureToken,
  });
  const profileHint = payload.hasSignature
    ? []
    : [
        paragraph(
          'Aún no registras la imagen de tu firma. Es opcional: si quieres que aparezca en la hoja de firmas, cárgala en «Mi perfil» antes de firmar; sin ella, la hoja mostrará el texto «Firmado electrónicamente por» con tu nombre.',
        ),
        button('Ir a Mi perfil', residentLoginUrl(context.appWebUrl)),
      ];

  return composeTenantEmail(
    {
      subject: `Firma del acta ${minutesCode} – ${describeSessionKind(kind)}`,
      title: `Firma del acta ${minutesCode}`,
      blocks: [
        paragraph(`Hola, ${memberName}:`),
        paragraph(
          `El Consejo de administración de ${context.tenant.name} te solicita firmar electrónicamente el acta de la ${describeSessionKind(kind)} del ${formatLongDate(heldAt)}. Adjuntamos el acta en PDF.`,
        ),
        field('Acta', minutesCode),
        field('Tu rol en la sesión', describeSessionRole(sessionRole)),
        field('Enlace válido hasta', formatDateTime(expiresAt)),
        paragraph(
          'Abre el enlace para revisar el acta e indicar si la firmas o no. Puedes dejar un comentario; si no la firmas, indica el motivo. Tu respuesta es definitiva.',
        ),
        button('Revisar y firmar el acta', signUrl),
        ...profileHint,
      ],
    },
    context,
  );
};

export const councilMinutesSignatureAnsweredTemplate: TenantEmailTemplate<
  'council-session.signature-answered'
> = (payload, context) => {
  const { memberName, kind, heldAt, minutesCode, answer, comment } = payload;
  return composeTenantEmail(
    {
      subject: `Constancia de tu respuesta al acta ${minutesCode}`,
      title: `Constancia: ${ANSWER_LABELS[answer].toLowerCase()} el acta ${minutesCode}`,
      blocks: [
        paragraph(`Hola, ${memberName}:`),
        paragraph(
          `Registramos tu respuesta a la solicitud de firma del acta de la ${describeSessionKind(kind)} de ${context.tenant.name} del ${formatLongDate(heldAt)}.`,
        ),
        field('Acta', minutesCode),
        field('Respuesta', ANSWER_LABELS[answer]),
        field('Tu rol en la sesión', describeSessionRole(payload.sessionRole)),
        field('Fecha y hora', formatDateTime(payload.answeredAt)),
        ...(comment ? [field('Comentario', comment)] : []),
        field('Huella del acta (SHA-256)', payload.minutesSha256),
        paragraph(
          'Cuando todos los firmantes respondan, recibirás el acta con la hoja de firmas.',
        ),
      ],
    },
    context,
  );
};

const greetingOf = (recipientName: string | null) =>
  recipientName
    ? `Hola, ${recipientName}:`
    : 'Hola, Consejo de administración:';

export const councilSessionClosedTemplate: TenantEmailTemplate<
  'council-session.closed'
> = (payload, context) => {
  const { kind, heldAt, minutesCode, signed, notSigned } = payload;
  return composeTenantEmail(
    {
      subject: `Acta ${minutesCode} firmada – ${describeSessionKind(kind)}`,
      title: `Acta ${minutesCode} firmada`,
      blocks: [
        paragraph(greetingOf(payload.recipientName)),
        paragraph(
          `Todos los firmantes respondieron la solicitud de firma del acta de la ${describeSessionKind(kind)} de ${context.tenant.name} del ${formatLongDate(heldAt)}. La sesión quedó cerrada.`,
        ),
        field('Acta', minutesCode),
        field('Firmaron', String(signed)),
        field('No firmaron', String(notSigned)),
        paragraph(
          'Adjuntamos el acta firmada: el acta cargada y, al final, la hoja de firmas con las firmas y los comentarios de todos los firmantes.',
        ),
      ],
    },
    context,
  );
};

export const councilMinutesSignatureDeclinedTemplate: TenantEmailTemplate<
  'council-session.signature-declined'
> = (payload, context) => {
  const { recipientName, signerName, kind, heldAt, minutesCode } = payload;
  return composeTenantEmail(
    {
      subject: `${signerName} no firmó el acta ${minutesCode}`,
      title: `Un firmante no firmó el acta ${minutesCode}`,
      blocks: [
        paragraph(`Hola, ${recipientName}:`),
        paragraph(
          `${signerName} respondió que no firma el acta de la ${describeSessionKind(kind)} de ${context.tenant.name} del ${formatLongDate(heldAt)}.`,
        ),
        field('Rol en la sesión', describeSessionRole(payload.sessionRole)),
        field('Fecha y hora', formatDateTime(payload.answeredAt)),
        field('Comentario', payload.comment),
        paragraph(
          'La respuesta queda en el expediente de la sesión y su comentario aparecerá en la hoja de firmas.',
        ),
      ],
    },
    context,
  );
};
