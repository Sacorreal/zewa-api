import { buildUrl } from '../../../../utils/url';
import type { TenantEmailTemplate } from '../contracts/email-template';
import { ACTIVATION_PATH, residentLoginUrl } from './app-links';
import { formatDateTime } from './email-formatters';
import { button, composeTenantEmail, link, paragraph } from './email-layout';

/**
 * Activación de la cuenta de una persona del conjunto (hoy, los consejeros).
 * Va a nombre del conjunto: ZEWA solo aparece en el pie.
 */
export const memberActivationTemplate: TenantEmailTemplate<
  'invitation.created'
> = ({ recipientName, activationToken, expiresAt }, context) => {
  const activationUrl = buildUrl(context.appWebUrl, ACTIVATION_PATH, {
    token: activationToken,
  });
  const tenantName = context.tenant.name;

  return composeTenantEmail(
    {
      subject: `${tenantName}: activa tu cuenta`,
      title: `Activa tu cuenta en ${tenantName}`,
      blocks: [
        paragraph(recipientName ? `Hola, ${recipientName}:` : 'Hola:'),
        paragraph(
          `Como miembro del consejo de administración de ${tenantName}, desde tu cuenta podrás gestionar las sesiones del consejo y firmar sus actas.`,
        ),
        paragraph(
          'Para activarla, abre el siguiente enlace y define tu contraseña. El enlace es personal y solo puede usarse una vez.',
        ),
        button('Activar mi cuenta', activationUrl),
        paragraph(
          `El enlace vence el ${formatDateTime(expiresAt)}; si expira, pide a la administración que te envíe uno nuevo.`,
        ),
        link(
          'Después de activarla, ingresa con tu correo y tu contraseña en el acceso de residentes, propietarios y consejeros:',
          residentLoginUrl(context.appWebUrl),
        ),
        paragraph(
          'Si no esperabas este correo, puedes ignorarlo: tu cuenta no se activará.',
        ),
      ],
    },
    context,
  );
};
