/**
 * [FUNDAMENTO COMPETENCIA CONSEJO]: documento, artículo y numeral del
 * reglamento que delega la facultad sancionatoria en el Consejo de
 * Administración (Ley 675 de 2001, art. 60). Cada expediente PSC copia la
 * vigente al abrirse.
 */
export interface CouncilAuthorityBasis {
  document: string;
  article: string;
  /** Opcional: no todos los artículos se dividen en numerales. */
  numeral: string | null;
}

export const COUNCIL_AUTHORITY_LIMITS = {
  document: 200,
  article: 40,
  numeral: 40,
} as const;

/** Quita espacios y convierte un numeral vacío en `null`. */
export function normalizeCouncilAuthority({
  document,
  article,
  numeral,
}: CouncilAuthorityBasis): CouncilAuthorityBasis {
  return {
    document: document.trim(),
    article: article.trim(),
    numeral: numeral?.trim() || null,
  };
}

/** Mensaje del primer problema, o `null` si es válida. */
export function councilAuthorityError({
  document,
  article,
}: CouncilAuthorityBasis): string | null {
  if (!document) {
    return 'Indica el documento que delega la facultad (p. ej. el reglamento de propiedad horizontal).';
  }
  if (!article) return 'Indica el artículo que delega la facultad.';
  return null;
}

export const sameCouncilAuthority = (
  a: CouncilAuthorityBasis,
  b: CouncilAuthorityBasis,
): boolean =>
  a.document === b.document &&
  a.article === b.article &&
  a.numeral === b.numeral;

/** «Reglamento de Propiedad Horizontal, artículo 45, numeral 3». */
export function formatCouncilAuthority({
  document,
  article,
  numeral,
}: CouncilAuthorityBasis): string {
  const parts = [document, `artículo ${article}`];
  if (numeral) parts.push(`numeral ${numeral}`);
  return parts.join(', ');
}
