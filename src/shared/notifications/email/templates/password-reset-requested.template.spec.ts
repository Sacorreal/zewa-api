import type { AppEventPayload } from '../../../events';
import type { EmailTemplateContext } from '../contracts/email-template';
import { passwordResetRequestedTemplate } from './password-reset-requested.template';

const payload: AppEventPayload<'password-reset.requested'> = {
  resetId: 'reset-1',
  email: 'admin@lospinos.co',
  resetToken: 'abc&x=1',
  expiresAt: new Date('2026-12-01T15:00:00Z'),
  audience: 'ADMINISTRATOR',
  tenantName: 'Conjunto Los Pinos',
};

const context: EmailTemplateContext = { appWebUrl: 'https://zewa.co' };

describe('passwordResetRequestedTemplate', () => {
  it('incluye el enlace, el acceso y la fecha de expiración', () => {
    const email = passwordResetRequestedTemplate(payload, context);

    expect(email.text).toContain(
      'https://zewa.co/restablecer-contrasena?token=abc%26x%3D1',
    );
    expect(email.html).toContain(
      'href="https://zewa.co/restablecer-contrasena?token=abc%26x%3D1"',
    );
    expect(email.text).toContain('como administrador de Conjunto Los Pinos');
    expect(email.text).toContain('1 de diciembre de 2026');
    expect(email.text).not.toMatch(/<[a-z]/i);
  });

  it('describe el acceso de residente sin conjunto cuando no se conoce', () => {
    const { text } = passwordResetRequestedTemplate(
      { ...payload, audience: 'RESIDENT', tenantName: null },
      context,
    );

    expect(text).toContain('ingresas como residente o propietario.');
  });

  it('escapa el nombre del conjunto', () => {
    const { html } = passwordResetRequestedTemplate(
      { ...payload, tenantName: '<script>alert(1)</script>' },
      context,
    );

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
