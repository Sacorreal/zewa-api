import { buildUrl } from '../../../../utils/url';
import type { EmailTemplate } from '../contracts/email-template';
import { describeCouncilRole } from './council-formatters';
import { formatDateTime } from './email-formatters';
import {
  renderButton,
  renderEmailLayout,
  renderParagraph,
} from './email-layout';

/** Ruta del frontend donde el propietario acepta o rechaza el nombramiento. */
export const COUNCIL_ACCEPTANCE_PATH = '/consejo/aceptacion';

export const councilMemberAppointedTemplate: EmailTemplate<
  'council-member.appointed'
> = (
  { memberName, tenantName, role, propertyLabel, acceptanceToken, expiresAt },
  { appWebUrl },
) => {
  const acceptanceUrl = buildUrl(appWebUrl, COUNCIL_ACCEPTANCE_PATH, {
    token: acceptanceToken,
  });
  const title = 'Confirma tu nombramiento en el consejo de administración';
  const lines = {
    greeting: `Hola, ${memberName}:`,
    intro: `La administración de ${tenantName} te registró como ${describeCouncilRole(role)}, como propietario de ${propertyLabel}.`,
    instructions:
      'El nombramiento queda en firme cuando lo aceptes. Abre el siguiente enlace para aceptarlo o rechazarlo. El enlace es personal y solo puede usarse una vez.',
    expiration: `El enlace vence el ${formatDateTime(expiresAt)}. Si expira, pide a la administración que te lo envíe de nuevo.`,
  };

  return {
    subject: `${tenantName}: confirma tu nombramiento en el consejo de administración`,
    html: renderEmailLayout(
      title,
      [
        renderParagraph(lines.greeting),
        renderParagraph(lines.intro),
        renderParagraph(lines.instructions),
        `<p style="margin:24px 0;">${renderButton('Responder al nombramiento', acceptanceUrl)}</p>`,
        renderParagraph(lines.expiration),
      ].join('\n'),
    ),
    text: [
      title,
      lines.greeting,
      lines.intro,
      lines.instructions,
      `Responder al nombramiento: ${acceptanceUrl}`,
      lines.expiration,
    ].join('\n\n'),
  };
};
