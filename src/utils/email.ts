/** Forma canónica de un correo: sin espacios exteriores y en minúsculas. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const MASK = '•••';

/**
 * Oculta la parte local del correo (`ana.perez@x.co` → `a•••z@x.co`) para
 * indicar a quién se dirige un enlace sin exponer la dirección completa.
 */
export function maskEmail(email: string): string {
  const [local, domain] = normalizeEmail(email).split('@');
  if (!local || !domain) return MASK;
  const last = local.length > 2 ? local.charAt(local.length - 1) : '';
  return `${local.charAt(0)}${MASK}${last}@${domain}`;
}
