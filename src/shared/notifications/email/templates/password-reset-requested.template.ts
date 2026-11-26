import { buildUrl } from '../../../../utils/url';
import type { AppEventPayload } from '../../../events';
import type { EmailTemplate } from '../contracts/email-template';
import { formatDateTime } from './email-formatters';
import {
  renderButton,
  renderEmailLayout,
  renderParagraph,
} from './email-layout';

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
  const title = 'Restablece tu contraseña de ZEWA';
  const lines = {
    intro: `Recibimos una solicitud para restablecer la contraseña de tu cuenta de ZEWA, con la que ingresas ${describeAccess(audience, tenantName)}.`,
    instructions:
      'Abre el siguiente enlace y define una contraseña nueva. El enlace es personal y solo puede usarse una vez. Al cambiarla, se cerrarán las sesiones abiertas en otros dispositivos.',
    expiration: `El enlace vence el ${formatDateTime(expiresAt)}. Si expira, solicita uno nuevo desde la página de inicio de sesión.`,
    ignore:
      'Si no solicitaste este cambio, ignora este correo: tu contraseña actual seguirá funcionando.',
  };

  return {
    subject: 'Restablece tu contraseña de ZEWA',
    html: renderEmailLayout(
      title,
      [
        renderParagraph(lines.intro),
        renderParagraph(lines.instructions),
        `<p style="margin:24px 0;">${renderButton('Restablecer contraseña', resetUrl)}</p>`,
        renderParagraph(lines.expiration),
        renderParagraph(lines.ignore),
      ].join('\n'),
    ),
    text: [
      title,
      lines.intro,
      lines.instructions,
      `Restablecer contraseña: ${resetUrl}`,
      lines.expiration,
      lines.ignore,
    ].join('\n\n'),
  };
};
