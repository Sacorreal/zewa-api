import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * Contador anual de una tabla `(<alcance>..., year, last_number)`. La tabla y
 * sus columnas son constantes del código, nunca entrada del cliente. La fila
 * es a la vez el contador y la configuración del número inicial: fijar el
 * próximo número `N` guarda `last_number = N - 1`. Sin fila, el año empieza en 1.
 */
export interface YearlySequence {
  table: string;
  /** Columnas que identifican el contador además del año (p. ej. `tenant_id`). */
  scopeColumns: readonly string[];
}

type Queryable = Pick<EntityManager, 'query'>;

interface LastNumberRow {
  last_number: number;
}

export interface ConfiguredSequence {
  /** Último número que tenía el contador antes de configurarlo. */
  previousLast: number;
  lastNumber: number;
}

const quoted = (identifier: string) => `"${identifier}"`;

function keyOf(sequence: YearlySequence) {
  const columns = [...sequence.scopeColumns, 'year'].map(quoted);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  return {
    table: quoted(sequence.table),
    columns: columns.join(', '),
    placeholders: placeholders.join(', '),
    where: columns
      .map((column, index) => `${column} = ${placeholders[index]}`)
      .join(' AND '),
    lastNumberParam: `$${columns.length + 1}`,
  };
}

/**
 * Asigna el siguiente número dentro de la transacción del llamador. Es un
 * upsert atómico: las solicitudes concurrentes se serializan en el bloqueo de
 * la fila y nunca obtienen el mismo número.
 */
export async function nextInSequence(
  manager: Queryable,
  sequence: YearlySequence,
  scope: readonly unknown[],
  year: number,
): Promise<number> {
  const key = keyOf(sequence);
  const [row] = await manager.query<LastNumberRow[]>(
    `INSERT INTO ${key.table} (${key.columns}, "last_number")
     VALUES (${key.placeholders}, 1)
     ON CONFLICT (${key.columns})
     DO UPDATE SET "last_number" = ${key.table}."last_number" + 1
     RETURNING "last_number"`,
    [...scope, year],
  );
  return row.last_number;
}

/** Último número asignado del año (0 si aún no empieza); `lock` bloquea la fila. */
export async function lastInSequence(
  runner: Queryable,
  sequence: YearlySequence,
  scope: readonly unknown[],
  year: number,
  { lock = false }: { lock?: boolean } = {},
): Promise<number> {
  const key = keyOf(sequence);
  const [row] = await runner.query<LastNumberRow[]>(
    `SELECT "last_number" FROM ${key.table} WHERE ${key.where}${lock ? ' FOR UPDATE' : ''}`,
    [...scope, year],
  );
  return row?.last_number ?? 0;
}

/**
 * Fija el próximo número del año. Nunca retrocede: si el próximo número es
 * menor o igual al último asignado responde 409, para no repetir números.
 * Debe correr dentro de una transacción (bloquea la fila).
 */
export async function configureSequence(
  manager: Queryable,
  sequence: YearlySequence,
  scope: readonly unknown[],
  year: number,
  nextNumber: number,
): Promise<ConfiguredSequence> {
  const lastNumber = nextNumber - 1;
  const previousLast = await lastInSequence(manager, sequence, scope, year, {
    lock: true,
  });
  if (lastNumber < previousLast) throw sequenceTooLowError(previousLast);

  const key = keyOf(sequence);
  const [row] = await manager.query<LastNumberRow[]>(
    `INSERT INTO ${key.table} (${key.columns}, "last_number")
     VALUES (${key.placeholders}, ${key.lastNumberParam})
     ON CONFLICT (${key.columns})
     DO UPDATE SET "last_number" = EXCLUDED."last_number"
     WHERE ${key.table}."last_number" <= EXCLUDED."last_number"
     RETURNING "last_number"`,
    [...scope, year, lastNumber],
  );
  if (!row) {
    throw sequenceTooLowError(
      await lastInSequence(manager, sequence, scope, year, { lock: true }),
    );
  }
  return { previousLast, lastNumber };
}

export const sequenceTooLowError = (lastNumber: number) =>
  new ConflictException(
    `Ya se asignó el consecutivo ${lastNumber} este año: el próximo debe ser mayor a ${lastNumber}.`,
  );
