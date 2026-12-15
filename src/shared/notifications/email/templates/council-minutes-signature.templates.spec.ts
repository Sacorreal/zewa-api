import type { AppEventPayload } from '../../../events';
import type { TenantEmailTemplateContext } from '../contracts/email-template';
import {
  councilMinutesSignatureAnsweredTemplate,
  councilMinutesSignatureDeclinedTemplate,
  councilSessionClosedTemplate,
  councilMinutesSignatureRequestedTemplate,
} from './council-minutes-signature.templates';

const context: TenantEmailTemplateContext = {
  appWebUrl: 'https://zewa.co',
  tenant: {
    name: 'Conjunto Los Pinos',
    logoUrl: null,
    replyTo: 'administracion@pinos.test',
  },
};

const requested: AppEventPayload<'council-session.signature-requested'> = {
  signerId: 'signer-1',
  tenantId: 'tenant-1',
  email: 'ana@pinos.test',
  memberName: 'Ana Gómez',
  sessionRole: 'SECRETARIO',
  kind: 'ORDINARY',
  heldAt: new Date('2026-12-20T23:00:00Z'),
  minutesCode: 'ACTA-CA-2026-007',
  minutesKey: 'tenants/tenant-1/council-sessions/acta.pdf',
  minutesFileName: 'acta.pdf',
  hasSignature: true,
  expiresAt: new Date('2026-12-27T23:00:00Z'),
  signatureToken: 'abc&x=1',
};

describe('councilMinutesSignatureRequestedTemplate', () => {
  it('lleva el acta, el rol de la sesión y el enlace de firma a nombre del conjunto', () => {
    const email = councilMinutesSignatureRequestedTemplate(requested, context);

    expect(email.subject).toBe(
      'Firma del acta ACTA-CA-2026-007 – sesión ordinaria del Consejo',
    );
    expect(email.text).toContain('Secretario');
    expect(email.text).toContain(
      'https://zewa.co/consejo/firma?token=abc%26x%3D1',
    );
    expect(email.text).not.toContain('Mi perfil');
    expect(email.sender?.name).toBe('Conjunto Los Pinos');
  });

  it('sugiere cargar la firma en «Mi perfil» a quien no la tiene', () => {
    const email = councilMinutesSignatureRequestedTemplate(
      { ...requested, hasSignature: false },
      context,
    );
    expect(email.text).toContain('Mi perfil');
    expect(email.text).toContain(
      'https://zewa.co/iniciar-sesion?modo=residente',
    );
  });
});

describe('constancia y aviso de la respuesta', () => {
  const answered: AppEventPayload<'council-session.signature-answered'> = {
    signerId: 'signer-1',
    tenantId: 'tenant-1',
    email: 'ana@pinos.test',
    memberName: 'Ana Gómez',
    sessionRole: 'PRESIDENTE',
    kind: 'EXTRAORDINARY',
    heldAt: new Date('2026-12-20T23:00:00Z'),
    minutesCode: 'ACTA-CA-2026-007',
    answer: 'NOT_SIGNED',
    comment: 'El acta omite mi intervención.',
    answeredAt: new Date('2026-12-21T15:00:00Z'),
    minutesSha256: 'a'.repeat(64),
  };

  it('la constancia incluye respuesta, comentario y la huella del acta', () => {
    const email = councilMinutesSignatureAnsweredTemplate(answered, context);
    expect(email.text).toContain('No firmó');
    expect(email.text).toContain('El acta omite mi intervención.');
    expect(email.text).toContain('a'.repeat(64));
  });

  it('el aviso a quien creó la sesión nombra al firmante y su comentario', () => {
    const email = councilMinutesSignatureDeclinedTemplate(
      {
        ...answered,
        email: 'luis@pinos.test',
        recipientName: 'Luis Pérez',
        signerName: 'Ana Gómez',
        comment: 'El acta omite mi intervención.',
      },
      context,
    );
    expect(email.subject).toBe('Ana Gómez no firmó el acta ACTA-CA-2026-007');
    expect(email.text).toContain('Hola, Luis Pérez');
    expect(email.text).toContain('El acta omite mi intervención.');
  });

  it('el acta firmada saluda al buzón del consejo y resume las respuestas', () => {
    const email = councilSessionClosedTemplate(
      {
        sessionId: 'session-1',
        tenantId: answered.tenantId,
        email: 'consejo@pinos.test',
        recipientName: null,
        kind: answered.kind,
        heldAt: answered.heldAt,
        minutesCode: 'ACTA-CA-2026-007',
        signedMinutesKey: 'key',
        signedMinutesFileName: 'ACTA-CA-2026-007-firmada.pdf',
        signed: 2,
        notSigned: 1,
      },
      context,
    );
    expect(email.subject).toContain('Acta ACTA-CA-2026-007 firmada');
    expect(email.text).toContain('Hola, Consejo de administración');
    expect(email.text).toContain('No firmaron');
  });
});
