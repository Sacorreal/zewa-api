import type { AppEventPayload } from '../../../events';
import type { TenantEmailTemplateContext } from '../contracts/email-template';
import { memberActivationTemplate } from './member-activation.template';

const payload: AppEventPayload<'invitation.created'> = {
  invitationId: 'inv-1',
  tenantId: 'tenant-1',
  clientName: 'Conjunto Los Pinos',
  email: 'ana@pinos.test',
  recipientName: 'Ana Gómez',
  audience: 'MEMBER',
  activationToken: 'abc&x=1',
  expiresAt: new Date('2026-12-08T15:00:00Z'),
};

const context: TenantEmailTemplateContext = {
  appWebUrl: 'https://zewa.co',
  tenant: {
    name: 'Conjunto Los Pinos',
    logoUrl: null,
    replyTo: 'administracion@pinos.test',
  },
};

describe('memberActivationTemplate', () => {
  it('sale a nombre del conjunto con el enlace de activación y el acceso de residentes', () => {
    const email = memberActivationTemplate(payload, context);

    expect(email.subject).toBe('Conjunto Los Pinos: activa tu cuenta');
    expect(email.sender).toEqual({
      name: 'Conjunto Los Pinos',
      replyTo: 'administracion@pinos.test',
    });
    expect(email.text).toContain('Hola, Ana Gómez:');
    expect(email.text).toContain('https://zewa.co/activar?token=abc%26x%3D1');
    expect(email.text).toContain(
      'https://zewa.co/iniciar-sesion?modo=residente',
    );
    expect(email.text).toContain('8 de diciembre de 2026');
  });

  it('ZEWA solo aparece en el pie', () => {
    const { text } = memberActivationTemplate(payload, context);
    const mentions = text.split('\n').filter((line) => line.includes('ZEWA'));

    expect(mentions.length).toBeLessThanOrEqual(1);
  });

  it('saluda sin nombre si no lo conoce y escapa el contenido', () => {
    const { text, html } = memberActivationTemplate(
      { ...payload, recipientName: null },
      { ...context, tenant: { ...context.tenant, name: '<b>Pinos</b>' } },
    );

    expect(text).toContain('Hola:');
    expect(html).not.toContain('<b>Pinos</b>');
  });
});
