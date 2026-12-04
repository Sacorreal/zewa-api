const ADDRESS_IN_ANGLE_BRACKETS = /<([^<>]+)>\s*$/;
/** Caracteres que romperían la cabecera `From` o permitirían inyectar otras. */
const UNSAFE_DISPLAY_NAME_CHARS = /["\\<>\r\n]/g;

/** Dirección de un remitente con o sin nombre visible (`ZEWA <no-reply@zewa.co>`). */
export function emailAddressOf(from: string): string {
  return ADDRESS_IN_ANGLE_BRACKETS.exec(from)?.[1].trim() ?? from.trim();
}

/** Misma dirección de envío con otro nombre visible, saneado y entre comillas. */
export function withDisplayName(from: string, displayName: string): string {
  const name = displayName
    .replace(UNSAFE_DISPLAY_NAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const address = emailAddressOf(from);
  return name ? `"${name}" <${address}>` : address;
}
