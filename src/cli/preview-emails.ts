import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { TenantEmailBrand } from '../shared/notifications/email/contracts/email-branding';
import type { RenderedEmail } from '../shared/notifications/email/contracts/email-template';
import { buildEmailOptions } from '../shared/notifications/email/email.config';
import { EmailService } from '../shared/notifications/email/email.service';
import { createEmailProvider } from '../shared/notifications/email/providers/email-provider.factory';
import { escapeHtml } from '../shared/notifications/email/templates/escape-html';
import { councilMemberAppointedTemplate } from '../shared/notifications/email/templates/council-member-appointed.template';
import { councilMemberRemovedTemplate } from '../shared/notifications/email/templates/council-member-removed.template';
import { councilNotificationEmailRegisteredTemplate } from '../shared/notifications/email/templates/council-notification-email-registered.template';
import {
  councilSessionCancelledTemplate,
  councilSessionConvenedTemplate,
} from '../shared/notifications/email/templates/council-session.templates';
import {
  councilMinutesSignatureAnsweredTemplate,
  councilMinutesSignatureDeclinedTemplate,
  councilMinutesSignatureRequestedTemplate,
  councilSessionClosedTemplate,
} from '../shared/notifications/email/templates/council-minutes-signature.templates';
import { invitationCreatedTemplate } from '../shared/notifications/email/templates/invitation-created.template';
import { memberActivationTemplate } from '../shared/notifications/email/templates/member-activation.template';
import { trimTrailingSlash } from '../utils/url';
import { loadCliEnvironment } from './cli-environment';
import { passwordResetRequestedTemplate } from '../shared/notifications/email/templates/password-reset-requested.template';

/**
 * Vista previa de los correos con datos de ejemplo (no toca la BD):
 *   pnpm email:preview                       # HTML en email-previews/
 *   pnpm email:preview -- --tenant "Conjunto Los Pinos" --logo-url https://.../logo.png
 *   pnpm email:preview -- --send correo@ejemplo.com   # además los envía con el proveedor de .env.<NODE_ENV>
 */
const OUTPUT_DIR = resolve('email-previews');
const DEFAULT_APP_WEB_URL = 'http://localhost:3000';

/** Logo de muestra embebido: sirve en el navegador, no en clientes de correo. */
const SAMPLE_LOGO_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112"><rect width="112" height="112" rx="24" fill="#2F6B3F"/><path d="M56 20 26 70h18l-14 22h52L68 70h18z" fill="#E8F3E6"/></svg>',
).toString('base64')}`;

interface PreviewArgs {
  tenantName: string;
  logoUrl: string | null;
  replyTo: string | null;
  sendTo: string | null;
}

interface Preview {
  file: string;
  label: string;
  email: RenderedEmail;
}

function readArgs(): PreviewArgs {
  const { values } = parseArgs({
    options: {
      tenant: { type: 'string' },
      'logo-url': { type: 'string' },
      'no-logo': { type: 'boolean' },
      'reply-to': { type: 'string' },
      send: { type: 'string' },
    },
  });
  return {
    tenantName: values.tenant ?? 'Conjunto Residencial Los Pinos',
    logoUrl: values['no-logo']
      ? null
      : (values['logo-url'] ?? (values.send ? null : SAMPLE_LOGO_DATA_URI)),
    replyTo: values['reply-to'] ?? 'administracion@lospinos.co',
    sendTo: values.send ?? null,
  };
}

function buildPreviews(appWebUrl: string, tenant: TenantEmailBrand): Preview[] {
  const inOneWeek = new Date(Date.now() + 7 * 24 * 3_600_000);
  const tenantContext = { appWebUrl, tenant };
  const invitation = {
    invitationId: 'preview',
    tenantId: 'preview',
    clientName: tenant.name,
    recipientName: null,
    activationToken: 'token-de-ejemplo',
    expiresAt: inOneWeek,
  };

  const councilSession = {
    inviteeId: 'preview',
    tenantId: 'preview',
    email: 'ana@ejemplo.com',
    memberName: 'Ana Gómez',
    kind: 'ORDINARY' as const,
    heldAt: inOneWeek,
    modality: 'VIRTUAL' as const,
    location: null,
    meetingUrl: 'https://meet.example.com/consejo',
    purpose: 'Aprobar el presupuesto de 2027 y revisar el avance de las obras.',
    calendarUid: 'council-session-preview@zewa',
  };

  const minutesSignature = {
    signerId: 'preview',
    tenantId: 'preview',
    sessionRole: 'SECRETARIO' as const,
    kind: 'ORDINARY' as const,
    heldAt: new Date(),
    minutesCode: `ACTA-CA-${new Date().getFullYear()}-007`,
  };

  return [
    {
      file: 'council-member-appointed.html',
      label: 'Consejo: nombramiento (a nombre del conjunto)',
      email: councilMemberAppointedTemplate(
        {
          councilMemberId: 'preview',
          email: 'ana@ejemplo.com',
          memberName: 'Ana Gómez',
          tenantId: 'preview',
          role: 'PRESIDENTE',
          propertyLabel: 'Torre 2 - Apartamento 1301',
          acceptanceToken: 'token-de-ejemplo',
          expiresAt: inOneWeek,
        },
        tenantContext,
      ),
    },
    {
      file: 'council-member-removed.html',
      label: 'Consejo: retiro (a nombre del conjunto)',
      email: councilMemberRemovedTemplate(
        {
          councilMemberId: 'preview',
          email: 'ana@ejemplo.com',
          memberName: 'Ana Gómez',
          tenantId: 'preview',
          role: 'SECRETARIO',
        },
        tenantContext,
      ),
    },
    {
      file: 'council-notification-email-registered.html',
      label: 'Consejo: correo colectivo registrado (a nombre del conjunto)',
      email: councilNotificationEmailRegisteredTemplate(
        {
          tenantId: 'preview',
          email: 'consejo@ejemplo.com',
          registeredAt: new Date(),
        },
        tenantContext,
      ),
    },
    {
      file: 'council-session-convened.html',
      label: 'Consejo: convocatoria a sesión (a nombre del conjunto)',
      email: councilSessionConvenedTemplate(
        { ...councilSession, responseToken: 'token-de-ejemplo' },
        tenantContext,
      ),
    },
    {
      file: 'council-session-cancelled.html',
      label: 'Consejo: cancelación de la sesión (a nombre del conjunto)',
      email: councilSessionCancelledTemplate(
        {
          ...councilSession,
          reason: 'Se reprograma por falta de quórum.',
        },
        tenantContext,
      ),
    },
    {
      file: 'council-minutes-signature-requested.html',
      label: 'Consejo: solicitud de firma del acta (a nombre del conjunto)',
      email: councilMinutesSignatureRequestedTemplate(
        {
          ...minutesSignature,
          email: 'ana@ejemplo.com',
          memberName: 'Ana Gómez',
          minutesKey: 'preview',
          minutesFileName: 'acta.pdf',
          hasSignature: false,
          expiresAt: inOneWeek,
          signatureToken: 'token-de-ejemplo',
        },
        tenantContext,
      ),
    },
    {
      file: 'council-minutes-signature-answered.html',
      label: 'Consejo: constancia de la firma del acta (a nombre del conjunto)',
      email: councilMinutesSignatureAnsweredTemplate(
        {
          ...minutesSignature,
          email: 'ana@ejemplo.com',
          memberName: 'Ana Gómez',
          answer: 'SIGNED',
          comment: null,
          answeredAt: new Date(),
          minutesSha256:
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        },
        tenantContext,
      ),
    },
    {
      file: 'council-minutes-signature-declined.html',
      label: 'Consejo: aviso de acta no firmada (a nombre del conjunto)',
      email: councilMinutesSignatureDeclinedTemplate(
        {
          ...minutesSignature,
          email: 'luis@ejemplo.com',
          recipientName: 'Luis Pérez',
          signerName: 'Ana Gómez',
          comment: 'El acta omite mi intervención sobre el presupuesto.',
          answeredAt: new Date(),
        },
        tenantContext,
      ),
    },
    {
      file: 'council-session-closed.html',
      label: 'Consejo: acta firmada y sesión cerrada (a nombre del conjunto)',
      email: councilSessionClosedTemplate(
        {
          sessionId: 'preview',
          tenantId: 'preview',
          email: 'ana@ejemplo.com',
          recipientName: 'Ana Gómez',
          kind: minutesSignature.kind,
          heldAt: minutesSignature.heldAt,
          minutesCode: minutesSignature.minutesCode,
          signedMinutesKey: 'preview',
          signedMinutesFileName: `${minutesSignature.minutesCode}-firmada.pdf`,
          signed: 3,
          notSigned: 1,
        },
        tenantContext,
      ),
    },
    {
      file: 'password-reset-requested.html',
      label: 'Recuperación de contraseña (a nombre de ZEWA)',
      email: passwordResetRequestedTemplate(
        {
          resetId: 'preview',
          email: 'ana@ejemplo.com',
          resetToken: 'token-de-ejemplo',
          expiresAt: inOneWeek,
          audience: 'RESIDENT',
          tenantName: tenant.name,
        },
        { appWebUrl },
      ),
    },
    {
      file: 'invitation-created.html',
      label: 'Invitación del cliente (a nombre de ZEWA)',
      email: invitationCreatedTemplate(
        {
          ...invitation,
          email: 'admin@ejemplo.com',
          audience: 'ADMINISTRATOR',
        },
        { appWebUrl },
      ),
    },
    {
      file: 'member-activation.html',
      label: 'Activación de la cuenta de un consejero (a nombre del conjunto)',
      email: memberActivationTemplate(
        {
          ...invitation,
          email: 'ana@ejemplo.com',
          recipientName: 'Ana Gómez',
          audience: 'MEMBER',
        },
        tenantContext,
      ),
    },
  ];
}

function senderLabel({ sender }: RenderedEmail): string {
  return sender
    ? `${sender.name} (responde a: ${sender.replyTo ?? 'nadie'})`
    : 'ZEWA (remitente configurado)';
}

function writePreviews(previews: Preview[]): string {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const { file, email } of previews) {
    writeFileSync(join(OUTPUT_DIR, file), email.html, 'utf8');
    writeFileSync(
      join(OUTPUT_DIR, file.replace(/\.html$/, '.txt')),
      email.text,
      'utf8',
    );
  }
  const items = previews
    .map(
      (preview) =>
        `<li><a href="${preview.file}">${escapeHtml(preview.label)}</a><br><small>Asunto: ${escapeHtml(preview.email.subject)} · De: ${escapeHtml(senderLabel(preview.email))}</small></li>`,
    )
    .join('\n');
  const index = join(OUTPUT_DIR, 'index.html');
  writeFileSync(
    index,
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Vista previa de correos</title></head><body style="font-family:Arial,sans-serif;padding:24px;line-height:1.8;"><h1>Vista previa de correos de ZEWA</h1><ul>${items}</ul></body></html>`,
    'utf8',
  );
  return index;
}

async function sendPreviews(previews: Preview[], to: string): Promise<void> {
  const read = (key: string) => process.env[key];
  const options = buildEmailOptions(read);
  const email = new EmailService(
    createEmailProvider(options.provider, read),
    options,
  );
  for (const preview of previews) {
    await email.send(to, {
      ...preview.email,
      subject: `[Prueba] ${preview.email.subject}`,
    });
    console.log(`Enviado: ${preview.label}`);
  }
}

async function main(): Promise<void> {
  loadCliEnvironment();
  const args = readArgs();
  const appWebUrl = trimTrailingSlash(
    process.env.ENDPOINT_APP_WEB ?? DEFAULT_APP_WEB_URL,
  );
  const previews = buildPreviews(appWebUrl, {
    name: args.tenantName,
    logoUrl: args.logoUrl,
    replyTo: args.replyTo,
  });

  console.log(`Vista previa: ${writePreviews(previews)}`);
  if (args.sendTo) await sendPreviews(previews, args.sendTo);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
