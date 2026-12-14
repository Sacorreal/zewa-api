import type { AppEventPayload } from '../../../events';
import type { TenantEmailTemplateContext } from '../contracts/email-template';
import { councilSessionCalendarAttachment } from './council-session-calendar';
import {
  councilSessionCancelledTemplate,
  councilSessionConvenedTemplate,
} from './council-session.templates';

const convened: AppEventPayload<'council-session.convened'> = {
  inviteeId: 'invitee-1',
  tenantId: 'tenant-1',
  email: 'ana@pinos.test',
  memberName: 'Ana Gómez',
  kind: 'EXTRAORDINARY',
  heldAt: new Date('2026-12-20T23:00:00Z'),
  modality: 'VIRTUAL',
  location: null,
  meetingUrl: 'https://meet.example.com/consejo',
  purpose: 'Aprobar el presupuesto',
  calendarUid: 'council-session-1@zewa',
  responseToken: 'abc&x=1',
};

const context: TenantEmailTemplateContext = {
  appWebUrl: 'https://zewa.co',
  tenant: {
    name: 'Conjunto Los Pinos',
    logoUrl: null,
    replyTo: 'administracion@pinos.test',
  },
};

describe('councilSessionConvenedTemplate', () => {
  it('incluye tipo, fecha, hora, enlace de la reunión, objeto y los botones de respuesta', () => {
    const email = councilSessionConvenedTemplate(convened, context);

    expect(email.subject).toBe(
      'Convocatoria a sesión extraordinaria del Consejo – 20 de diciembre de 2026',
    );
    expect(email.text).toContain('https://meet.example.com/consejo');
    expect(email.text).toContain('Aprobar el presupuesto');
    expect(email.text).toContain(
      'https://zewa.co/consejo/convocatoria?token=abc%26x%3D1&respuesta=ACCEPTED',
    );
    expect(email.text).toContain(
      'https://zewa.co/consejo/convocatoria?token=abc%26x%3D1&respuesta=DECLINED',
    );
    expect(email.sender?.name).toBe('Conjunto Los Pinos');
  });
});

describe('councilSessionCancelledTemplate', () => {
  it('incluye el motivo', () => {
    const email = councilSessionCancelledTemplate(
      { ...convened, reason: 'Falta de quórum' },
      context,
    );
    expect(email.subject).toContain('Cancelación de la sesión extraordinaria');
    expect(email.text).toContain('Falta de quórum');
  });
});

describe('councilSessionCalendarAttachment', () => {
  const organizer = {
    tenantName: 'Conjunto Los Pinos',
    email: 'administracion@pinos.test',
  };

  it('adjunta la convocatoria con el enlace de la reunión como lugar', () => {
    const attachment = councilSessionCalendarAttachment(
      convened,
      'REQUEST',
      organizer,
    );
    const ics = attachment.content.toString('utf8').replace(/\r\n /g, '');
    expect(attachment.filename).toBe('convocatoria.ics');
    expect(attachment.contentType).toContain('method=REQUEST');
    expect(ics).toContain('UID:council-session-1@zewa');
    expect(ics).toContain('LOCATION:https://meet.example.com/consejo');
    expect(ics).toContain(
      'SUMMARY:Sesión extraordinaria del Consejo de Conjunto Los Pinos',
    );
  });

  it('la cancelación usa el mismo UID con una secuencia mayor', () => {
    const attachment = councilSessionCalendarAttachment(
      { ...convened, reason: 'x' },
      'CANCEL',
      organizer,
    );
    const ics = attachment.content.toString('utf8');
    expect(attachment.filename).toBe('cancelacion.ics');
    expect(ics).toContain('UID:council-session-1@zewa');
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('SEQUENCE:1');
  });
});
