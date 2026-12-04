import { buildUrl } from '../../../../utils/url';
import type { TenantEmailTemplate } from '../contracts/email-template';
import { describeCouncilRole } from './council-formatters';
import { formatDateTime } from './email-formatters';
import { button, composeTenantEmail, paragraph } from './email-layout';

/** Ruta del frontend donde el propietario acepta o rechaza el nombramiento. */
export const COUNCIL_ACCEPTANCE_PATH = '/consejo/aceptacion';

export const councilMemberAppointedTemplate: TenantEmailTemplate<
  'council-member.appointed'
> = (
  { memberName, role, propertyLabel, acceptanceToken, expiresAt },
  context,
) => {
  const acceptanceUrl = buildUrl(context.appWebUrl, COUNCIL_ACCEPTANCE_PATH, {
    token: acceptanceToken,
  });
  const tenantName = context.tenant.name;

  return composeTenantEmail(
    {
      subject: `${tenantName}: confirma tu nombramiento en el consejo de administración`,
      title: 'Confirma tu nombramiento en el consejo de administración',
      blocks: [
        paragraph(`Hola, ${memberName}:`),
        paragraph(
          `La administración de ${tenantName} te registró como ${describeCouncilRole(role)}, como propietario de ${propertyLabel}.`,
        ),
        paragraph(
          'El nombramiento queda en firme cuando lo aceptes. Abre el siguiente enlace para aceptarlo o rechazarlo. El enlace es personal y solo puede usarse una vez.',
        ),
        button('Responder al nombramiento', acceptanceUrl),
        paragraph(
          `El enlace vence el ${formatDateTime(expiresAt)}. Si expira, pide a la administración que te lo envíe de nuevo.`,
        ),
      ],
    },
    context,
  );
};
