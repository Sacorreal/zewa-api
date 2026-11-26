/** Escapa los comodines de `LIKE`/`ILIKE` para buscar el texto literal. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Patrón `ILIKE` que contiene el texto en cualquier posición. */
export function containsPattern(value: string): string {
  return `%${escapeLike(value)}%`;
}
