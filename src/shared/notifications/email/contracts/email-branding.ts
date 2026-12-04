/**
 * Identidad del conjunto con la que sale un correo dirigido a sus miembros:
 * el conjunto es quien notifica; ZEWA solo es la plataforma de envío.
 */
export interface TenantEmailBrand {
  name: string;
  /** URL pública y estable del logo (no prefirmada), o `null` si no tiene. */
  logoUrl: string | null;
  /** Correo de contacto del conjunto para las respuestas, si lo registró. */
  replyTo: string | null;
}

/**
 * Puerto con el que el canal de correo obtiene la identidad de un conjunto.
 * Lo implementa el módulo de conjuntos y se enlaza en `EmailNotificationsModule.forRoot`.
 */
export abstract class TenantEmailBrandSource {
  abstract brandOf(tenantId: string): Promise<TenantEmailBrand>;
}
