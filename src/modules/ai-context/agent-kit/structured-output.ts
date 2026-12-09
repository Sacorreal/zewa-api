import { LlmInvalidOutputError } from '../../../shared/ai';

/**
 * Piezas de los esquemas de salida estructurada. Son compatibles con el modo
 * estricto de todos los proveedores: cada propiedad es obligatoria y lo
 * opcional se declara anulable.
 */
export const stringField = { type: 'string' } as const;
export const nullableString = { type: ['string', 'null'] } as const;
export const nullableNumber = { type: ['number', 'null'] } as const;
export const booleanField = { type: 'boolean' } as const;

export const strictObject = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const arrayOf = (items: unknown) => ({ type: 'array', items });

export const enumField = (values: readonly string[]) => ({
  type: 'string',
  enum: [...values],
});

export const nullableEnumField = (values: readonly string[]) => ({
  type: ['string', 'null'],
  enum: [...values, null],
});

/** Cita a un documento normativo por la etiqueta que vio el modelo (`D1`...). */
export interface NormativeCitation {
  documentLabel: string;
  article: string | null;
  numeral: string | null;
  page: string | null;
  excerpt: string;
}

export const CITATION_JSON_SCHEMA = strictObject({
  documentLabel: stringField,
  article: nullableString,
  numeral: nullableString,
  page: nullableString,
  excerpt: stringField,
});

// ── Validación de la salida del modelo (nunca se confía en el proveedor) ──

export type Json = Record<string, unknown>;

export const fail = (path: string): never => {
  throw new LlmInvalidOutputError(`campo inválido: ${path}`);
};

export const record = (value: unknown, path: string): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : fail(path);

export const text = (value: unknown, path: string): string =>
  typeof value === 'string' && value.trim() ? value.trim() : fail(path);

export const optionalText = (value: unknown, path: string): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return fail(path);
  return value.trim() || null;
};

export const optionalNumber = (value: unknown, path: string): number | null => {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : fail(path);
};

export const flag = (value: unknown, path: string): boolean =>
  typeof value === 'boolean' ? value : fail(path);

export const oneOf = <T extends string>(
  allowed: readonly T[],
  value: unknown,
  path: string,
): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fail(path);

export const optionalOneOf = <T extends string>(
  allowed: readonly T[],
  value: unknown,
  path: string,
): T | null =>
  value === null || value === undefined ? null : oneOf(allowed, value, path);

export const list = <T>(
  value: unknown,
  path: string,
  item: (entry: unknown, path: string) => T,
): T[] =>
  Array.isArray(value)
    ? value.map((entry, index) => item(entry, `${path}[${index}]`))
    : fail(path);

export const textList = (value: unknown, path: string): string[] =>
  list(value, path, text);

export const citationOf = (value: unknown, path: string): NormativeCitation => {
  const json = record(value, path);
  return {
    documentLabel: text(json.documentLabel, `${path}.documentLabel`),
    article: optionalText(json.article, `${path}.article`),
    numeral: optionalText(json.numeral, `${path}.numeral`),
    page: optionalText(json.page, `${path}.page`),
    excerpt: text(json.excerpt, `${path}.excerpt`),
  };
};
