import type { TenantEmailTemplate } from '../contracts/email-template';
import { describeCouncilRole } from './council-formatters';
import { composeTenantEmail, paragraph } from './email-layout';

export const councilMemberRemovedTemplate: TenantEmailTemplate<
  'council-member.removed'
> = ({ memberName, role }, context) => {
  const tenantName = context.tenant.name;

  return composeTenantEmail(
    {
      subject: `${tenantName}: retiro del consejo de administración`,
      title: 'Tu nombramiento en el consejo de administración terminó',
      blocks: [
        paragraph(`Hola, ${memberName}:`),
        paragraph(
          `La administración de ${tenantName} registró tu retiro como ${describeCouncilRole(role)}. Si recibiste un enlace para aceptar el nombramiento, ya no es válido.`,
        ),
        paragraph(
          'Si tienes dudas sobre este cambio, comunícate con la administración del conjunto.',
        ),
      ],
    },
    context,
  );
};
