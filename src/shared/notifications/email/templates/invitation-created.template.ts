import { buildUrl } from '../../../../utils/url';
import type { EmailTemplate } from '../contracts/email-template';
import { formatDateTime } from './email-formatters';
import { button, composePlatformEmail, paragraph } from './email-layout';

/** Ruta del frontend donde el administrador define su contraseña. */
export const ACTIVATION_PATH = '/activar';

export const invitationCreatedTemplate: EmailTemplate<'invitation.created'> = (
  { clientName, activationToken, expiresAt },
  { appWebUrl },
) => {
  const activationUrl = buildUrl(appWebUrl, ACTIVATION_PATH, {
    token: activationToken,
  });

  return composePlatformEmail({
    subject: `Activa tu cuenta de ZEWA para ${clientName}`,
    title: `Bienvenido a ZEWA, ${clientName}`,
    blocks: [
      paragraph(
        `Fuiste registrado como administrador del conjunto ${clientName} en ZEWA, la plataforma para la gestión de tu propiedad horizontal.`,
      ),
      paragraph(
        'Para activar tu cuenta, abre el siguiente enlace y define tu contraseña. El enlace es personal y solo puede usarse una vez.',
      ),
      button('Activar mi cuenta', activationUrl),
      paragraph(
        `La invitación vence el ${formatDateTime(expiresAt)}. Si expira, solicita un nuevo enlace al equipo de ZEWA.`,
      ),
      paragraph(
        'Si no esperabas este correo, puedes ignorarlo: tu cuenta no se activará.',
      ),
    ],
  });
};
