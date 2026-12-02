import type { AppEventPayload } from '../../../events';
import type { EmailTemplateContext } from '../contracts/email-template';
import { councilMemberAppointedTemplate } from './council-member-appointed.template';
import { councilMemberRemovedTemplate } from './council-member-removed.template';
import { councilNotificationEmailRegisteredTemplate } from './council-notification-email-registered.template';

const appointed: AppEventPayload<'council-member.appointed'> = {
  councilMemberId: 'member-1',
  email: 'ana@pinos.test',
  memberName: 'Ana Gómez',
  tenantName: 'Conjunto Los Pinos',
  role: 'PRESIDENTE',
  propertyLabel: 'Torre 2 - Apto 1301',
  acceptanceToken: 'abc&x=1',
  expiresAt: new Date('2026-12-08T15:00:00Z'),
};

const context: EmailTemplateContext = { appWebUrl: 'https://zewa.co' };

describe('councilMemberAppointedTemplate', () => {
  it('incluye el enlace, el rol, el inmueble y el vencimiento', () => {
    const email = councilMemberAppointedTemplate(appointed, context);

    expect(email.text).toContain(
      'https://zewa.co/consejo/aceptacion?token=abc%26x%3D1',
    );
    expect(email.html).toContain(
      'href="https://zewa.co/consejo/aceptacion?token=abc%26x%3D1"',
    );
    expect(email.text).toContain(
      'presidente del consejo de administración, como propietario de Torre 2 - Apto 1301',
    );
    expect(email.text).toContain('8 de diciembre de 2026');
    expect(email.subject).toContain('Conjunto Los Pinos');
    expect(email.text).not.toMatch(/<[a-z]/i);
  });

  it('escapa los datos del conjunto y la persona', () => {
    const { html } = councilMemberAppointedTemplate(
      { ...appointed, memberName: '<b>Ana</b>' },
      context,
    );

    expect(html).not.toContain('<b>Ana</b>');
    expect(html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
  });
});

describe('councilMemberRemovedTemplate', () => {
  it('informa el retiro y que el enlace ya no sirve', () => {
    const { text } = councilMemberRemovedTemplate(
      { ...appointed, role: 'SECRETARIO' },
      context,
    );

    expect(text).toContain('retiro como secretario del consejo');
    expect(text).toContain('ya no es válido');
  });
});

describe('councilNotificationEmailRegisteredTemplate', () => {
  it('confirma el registro del correo colectivo y escapa el nombre del conjunto', () => {
    const { subject, html, text } = councilNotificationEmailRegisteredTemplate(
      {
        tenantId: 'tenant-1',
        tenantName: '<i>Los Pinos</i>',
        email: 'consejo@pinos.test',
        registeredAt: new Date('2026-12-02T15:00:00Z'),
      },
      context,
    );

    expect(subject).toContain('correo del consejo de administración');
    expect(text).toContain('correo de notificaciones del consejo');
    expect(html).not.toContain('<i>Los Pinos</i>');
  });
});
