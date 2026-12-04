import type { TenantEmailTemplate } from '../contracts/email-template';
import { composeTenantEmail, paragraph } from './email-layout';

export const councilNotificationEmailRegisteredTemplate: TenantEmailTemplate<
  'council.notification-email-registered'
> = (_payload, context) => {
  const tenantName = context.tenant.name;

  return composeTenantEmail(
    {
      subject: `${tenantName}: correo del consejo de administración`,
      title: 'Correo del consejo de administración registrado',
      blocks: [
        paragraph(
          `La administración de ${tenantName} registró esta dirección como el correo de notificaciones del consejo de administración.`,
        ),
        paragraph(
          'Las comunicaciones dirigidas al consejo como órgano llegarán aquí. Si es una lista o un buzón compartido, todos sus integrantes las recibirán.',
        ),
        paragraph(
          'Si no esperabas este correo, comunícate con la administración del conjunto.',
        ),
      ],
    },
    context,
  );
};
