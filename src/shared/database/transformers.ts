import type { ValueTransformer } from 'typeorm';

/** `bigint` llega como texto desde PostgreSQL; aquí se usa para tamaños de archivo. */
export const bigintTransformer: ValueTransformer = {
  to: (value: number) => value,
  from: (value: string) => Number(value),
};

/** Igual que `bigintTransformer`, para columnas que admiten `NULL`. */
export const nullableBigintTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

/** `numeric` llega como texto desde PostgreSQL; para montos en pesos enteros. */
export const numericTransformer: ValueTransformer = bigintTransformer;
