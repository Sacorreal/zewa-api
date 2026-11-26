/** Inserciones masivas por lotes, para no exceder el límite de parámetros de PostgreSQL. */
export const DEFAULT_CHUNK_SIZE = 500;

export function chunked<T>(
  items: readonly T[],
  size: number = DEFAULT_CHUNK_SIZE,
): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}
