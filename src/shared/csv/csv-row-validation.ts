import { type ClassConstructor, plainToInstance } from 'class-transformer';
import { type ValidationError, validateSync } from 'class-validator';
import type { CsvRow } from './csv';
import type { CsvRowError } from './csv-validation.exception';

export interface ValidatedCsvRow<T> {
  line: number;
  value: T;
}

export interface CsvRowMapping<K extends string, T extends object> {
  dto: ClassConstructor<T>;
  /** Propiedad del DTO → columna del CSV de la que sale. */
  columns: Record<string, K>;
}

/**
 * Valida cada fila con el mismo DTO del alta manual, para que la carga masiva
 * y el formulario apliquen exactamente las mismas reglas.
 */
export function validateCsvRows<K extends string, T extends object>(
  rows: readonly CsvRow<K>[],
  { dto, columns }: CsvRowMapping<K, T>,
): { valid: ValidatedCsvRow<T>[]; errors: CsvRowError[] } {
  const valid: ValidatedCsvRow<T>[] = [];
  const errors: CsvRowError[] = [];

  for (const { line, values } of rows) {
    const plain = Object.fromEntries(
      Object.entries(columns).map(([property, column]) => [
        property,
        values[column],
      ]),
    );
    const instance = plainToInstance(dto, plain);
    const failures = validateSync(instance, { forbidUnknownValues: false });

    if (failures.length === 0) {
      valid.push({ line, value: instance });
      continue;
    }
    for (const failure of failures) {
      errors.push({
        line,
        column: columns[failure.property],
        message: firstMessage(failure),
      });
    }
  }
  return { valid, errors };
}

function firstMessage({ constraints }: ValidationError): string {
  return Object.values(constraints ?? {})[0] ?? 'Valor no válido.';
}
