import type { TenantEmailTemplate } from '../contracts/email-template';
import { composeTenantEmail } from './email-layout';

/**
 * Correo del expediente sancionatorio. Su contenido lo arma el módulo de
 * plantillas del expediente, que resuelve las variables; aquí solo se le
 * pone el marco del conjunto.
 */
export const sanctionNoticeTemplate: TenantEmailTemplate<
  'sanction-notice.requested'
> = ({ content }, context) => composeTenantEmail(content, context);
