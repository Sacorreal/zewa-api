import type { AppEventName, AppEventPayload } from '../../../events';
import type { TenantEmailBrand } from './email-branding';

/** Remitente propio de un correo; sin él, sale con el remitente de ZEWA. */
export interface EmailSender {
  name: string;
  replyTo: string | null;
}

/** Contenido de un correo ya renderizado. */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  sender?: EmailSender;
}

/** Configuración que las plantillas necesitan para armar enlaces. */
export interface EmailTemplateContext {
  appWebUrl: string;
}

/** Contexto de los correos que un conjunto envía a sus miembros. */
export interface TenantEmailTemplateContext extends EmailTemplateContext {
  tenant: TenantEmailBrand;
}

/** Plantilla pura de un correo de la plataforma (firmado por ZEWA). */
export type EmailTemplate<E extends AppEventName> = (
  payload: AppEventPayload<E>,
  context: EmailTemplateContext,
) => RenderedEmail;

/** Plantilla pura de un correo enviado a nombre de un conjunto. */
export type TenantEmailTemplate<E extends AppEventName> = (
  payload: AppEventPayload<E>,
  context: TenantEmailTemplateContext,
) => RenderedEmail;
