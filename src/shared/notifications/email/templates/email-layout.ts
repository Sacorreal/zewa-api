import type { TenantEmailBrand } from '../contracts/email-branding';
import type {
  EmailSender,
  RenderedEmail,
  TenantEmailTemplateContext,
} from '../contracts/email-template';
import { escapeHtml } from './escape-html';

const COLORS = {
  night: '#14263D',
  petrol: '#167C72',
  text: '#1F2937',
  muted: '#6B7280',
  background: '#F3F4F6',
  surface: '#FFFFFF',
};

const FONT_STACK = "Inter, 'Segoe UI', Arial, sans-serif";
const LOGO_HEIGHT_PX = 56;

/** Bloque del cuerpo de un correo; se renderiza en HTML y en texto plano. */
export type EmailBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'button'; label: string; url: string }
  | { kind: 'field'; label: string; value: string }
  | { kind: 'link'; text: string; url: string };

export const paragraph = (text: string): EmailBlock => ({
  kind: 'paragraph',
  text,
});

export const button = (label: string, url: string): EmailBlock => ({
  kind: 'button',
  label,
  url,
});

/** Dato etiquetado: «Expediente: LP-IPA-T3101-2026-1». */
export const field = (label: string, value: string): EmailBlock => ({
  kind: 'field',
  label,
  value,
});

/** Texto seguido de un enlace secundario (sin botón). */
export const link = (text: string, url: string): EmailBlock => ({
  kind: 'link',
  text,
  url,
});

export interface EmailContent {
  subject: string;
  title: string;
  blocks: EmailBlock[];
}

/** Correo de la plataforma: encabezado y remitente de ZEWA. */
export function composePlatformEmail(content: EmailContent): RenderedEmail {
  return composeEmail(content, PLATFORM_FRAME);
}

/** Correo a nombre del conjunto: su nombre y logo; ZEWA solo en el pie. */
export function composeTenantEmail(
  content: EmailContent,
  { appWebUrl, tenant }: TenantEmailTemplateContext,
): RenderedEmail {
  return composeEmail(content, tenantFrame(tenant, appWebUrl));
}

/** Marco de marca de un correo: encabezado, pie y remitente. */
interface BrandFrame {
  headerHtml: string;
  footerHtml: string;
  footerText: string;
  sender?: EmailSender;
}

const PLATFORM_NOTICE =
  'Este es un mensaje automático de ZEWA. Por favor no respondas a este correo.';

const PLATFORM_FRAME: BrandFrame = {
  headerHtml: `<tr><td style="background:${COLORS.night};padding:20px 32px;color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:1px;">ZEWA</td></tr>`,
  footerHtml: escapeHtml(PLATFORM_NOTICE),
  footerText: PLATFORM_NOTICE,
};

function tenantFrame(
  { name, logoUrl, replyTo }: TenantEmailBrand,
  appWebUrl: string,
): BrandFrame {
  const reply = replyTo
    ? 'Si tienes preguntas, comunícate con la administración.'
    : 'Por favor no respondas a este correo; si tienes preguntas, comunícate con la administración.';
  const platform = 'la plataforma para la gestión de propiedad horizontal.';
  return {
    headerHtml: renderTenantHeader(name, logoUrl),
    footerHtml: `${escapeHtml(reply)}<br>Notificación enviada por ${escapeHtml(name)} a través de <a href="${escapeHtml(appWebUrl)}" style="color:${COLORS.petrol};text-decoration:none;font-weight:600;">ZEWA</a>, ${platform}`,
    footerText: `${reply}\nNotificación enviada por ${name} a través de ZEWA (${appWebUrl}), ${platform}`,
    sender: { name, replyTo },
  };
}

function composeEmail(
  { subject, title, blocks }: EmailContent,
  frame: BrandFrame,
): RenderedEmail {
  return {
    subject,
    html: renderHtml(title, blocks.map(renderBlockHtml).join('\n'), frame),
    text: [
      title,
      ...blocks.map(renderBlockText),
      `—\n${frame.footerText}`,
    ].join('\n\n'),
    ...(frame.sender && { sender: frame.sender }),
  };
}

function renderTenantHeader(name: string, logoUrl: string | null): string {
  const logoCell = logoUrl
    ? `<td style="padding-right:16px;"><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(name)}" height="${LOGO_HEIGHT_PX}" style="display:block;height:${LOGO_HEIGHT_PX}px;width:auto;max-width:180px;border:0;"></td>`
    : '';
  return `<tr><td style="padding:20px 32px;border-bottom:3px solid ${COLORS.petrol};">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>${logoCell}<td style="font-size:18px;font-weight:700;color:${COLORS.night};">${escapeHtml(name)}</td></tr></table>
        </td></tr>`;
}

function renderBlockHtml(block: EmailBlock): string {
  switch (block.kind) {
    case 'button':
      return `<p style="margin:24px 0;"><a href="${escapeHtml(block.url)}" style="display:inline-block;padding:12px 24px;background:${COLORS.petrol};color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;">${escapeHtml(block.label)}</a></p>`;
    case 'field':
      return `<p style="margin:0 0 8px;line-height:1.6;"><strong>${escapeHtml(block.label)}:</strong> ${escapeHtml(block.value)}</p>`;
    case 'link':
      return `<p style="margin:0 0 16px;line-height:1.6;">${escapeHtml(block.text)} <a href="${escapeHtml(block.url)}" style="color:${COLORS.petrol};font-weight:600;">${escapeHtml(block.url)}</a></p>`;
    case 'paragraph':
      return `<p style="margin:0 0 16px;line-height:1.6;">${escapeHtml(block.text)}</p>`;
  }
}

function renderBlockText(block: EmailBlock): string {
  switch (block.kind) {
    case 'button':
      return `${block.label}: ${block.url}`;
    case 'field':
      return `${block.label}: ${block.value}`;
    case 'link':
      return `${block.text} ${block.url}`;
    case 'paragraph':
      return block.text;
  }
}

function renderHtml(
  title: string,
  bodyHtml: string,
  frame: BrandFrame,
): string {
  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px 0;background:${COLORS.background};font-family:${FONT_STACK};color:${COLORS.text};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${COLORS.surface};border-radius:8px;overflow:hidden;">
        ${frame.headerHtml}
        <tr><td style="padding:32px;font-size:15px;">
          <h1 style="margin:0 0 20px;font-size:22px;color:${COLORS.night};">${escapeHtml(title)}</h1>
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:16px 32px;font-size:12px;line-height:1.6;color:${COLORS.muted};border-top:1px solid ${COLORS.background};">${frame.footerHtml}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
