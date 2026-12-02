import type { EmailTemplate } from '../contracts/email-template';
import { renderEmailLayout, renderParagraph } from './email-layout';

export const councilNotificationEmailRegisteredTemplate: EmailTemplate<
  'council.notification-email-registered'
> = ({ tenantName }) => {
  const title = 'Correo del consejo de administración registrado';
  const lines = {
    body: `La administración de ${tenantName} registró esta dirección como el correo de notificaciones del consejo de administración.`,
    scope:
      'Las comunicaciones dirigidas al consejo como órgano llegarán aquí. Si es una lista o un buzón compartido, todos sus integrantes las recibirán.',
    contact:
      'Si no esperabas este correo, comunícate con la administración del conjunto.',
  };
  const paragraphs = [lines.body, lines.scope, lines.contact];

  return {
    subject: `${tenantName}: correo del consejo de administración`,
    html: renderEmailLayout(title, paragraphs.map(renderParagraph).join('\n')),
    text: [title, ...paragraphs].join('\n\n'),
  };
};
