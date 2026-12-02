import type { EmailTemplate } from '../contracts/email-template';
import { describeCouncilRole } from './council-formatters';
import { renderEmailLayout, renderParagraph } from './email-layout';

export const councilMemberRemovedTemplate: EmailTemplate<
  'council-member.removed'
> = ({ memberName, tenantName, role }) => {
  const title = 'Tu nombramiento en el consejo de administración terminó';
  const lines = {
    greeting: `Hola, ${memberName}:`,
    body: `La administración de ${tenantName} registró tu retiro como ${describeCouncilRole(role)}. Si recibiste un enlace para aceptar el nombramiento, ya no es válido.`,
    contact:
      'Si tienes dudas sobre este cambio, comunícate con la administración del conjunto.',
  };

  return {
    subject: `${tenantName}: retiro del consejo de administración`,
    html: renderEmailLayout(
      title,
      [lines.greeting, lines.body, lines.contact]
        .map(renderParagraph)
        .join('\n'),
    ),
    text: [title, lines.greeting, lines.body, lines.contact].join('\n\n'),
  };
};
