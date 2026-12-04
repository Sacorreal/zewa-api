import { buildUrl } from '../../../../utils/url';
import type { AppEventPayload } from '../../../events';
import type { EmailTemplate } from '../contracts/email-template';
import { formatDateTime } from './email-formatters';
import { button, composePlatformEmail, paragraph } from './email-layout';

/** Ruta del frontend donde se define la contraseña nueva. */
export const PASSWORD_RESET_PATH = '/restablecer-contrasena';

type Audience = AppEventPayload<'password-reset.requested'>['audience'];

const ACCESS_DESCRIPTION: Record<Audience, string> = {
  ADMINISTRATOR: 'como administrador',
  RESIDENT: 'como residente o propietario',
};

function describeAccess(audience: Audience, tenantName: string | null): string {
  const access = ACCESS_DESCRIPTION[audience];
  return tenantName ? `${access} de ${tenantName}` : access;
}

export const passwordResetRequestedTemplate: EmailTemplate<
  'password-reset.requested'
> = ({ resetToken, expiresAt, audience, tenantName }, { appWebUrl }) => {
  const resetUrl = buildUrl(appWebUrl, PASSWORD_RESET_PATH, {
    token: resetToken,
  });

  return composePlatformEmail({
    subject: 'Restablece tu contraseña de ZEWA',
    title: 'Restablece tu contraseña de ZEWA',
    blocks: [
      paragraph(
        `Recibimos una solicitud para restablecer la contraseña de tu cuenta de ZEWA, con la que ingresas ${describeAccess(audience, tenantName)}.`,
      ),
      paragraph(
        'Abre el siguiente enlace y define una contraseña nueva. El enlace es personal y solo puede usarse una vez. Al cambiarla, se cerrarán las sesiones abiertas en otros dispositivos.',
      ),
      button('Restablecer contraseña', resetUrl),
      paragraph(
        `El enlace vence el ${formatDateTime(expiresAt)}. Si expira, solicita uno nuevo desde la página de inicio de sesión.`,
      ),
      paragraph(
        'Si no solicitaste este cambio, ignora este correo: tu contraseña actual seguirá funcionando.',
      ),
    ],
  });
};
