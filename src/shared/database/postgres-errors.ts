import { QueryFailedError } from 'typeorm';

const UNIQUE_VIOLATION = '23505';
/** `NO ACTION` informa `foreign_key_violation`; `RESTRICT`, `restrict_violation`. */
const REFERENCED_ROW_CODES = new Set(['23503', '23001']);

interface PostgresDriverError {
  code?: string;
  constraint?: string;
}

/** `true` si el error es una violación de la restricción UNIQUE indicada. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = error.driverError as PostgresDriverError;
  return (
    driverError.code === UNIQUE_VIOLATION &&
    driverError.constraint === constraint
  );
}

/** `true` si el error es porque otra tabla aún referencia la fila (al borrarla). */
export function isForeignKeyViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    REFERENCED_ROW_CODES.has(
      (error.driverError as PostgresDriverError).code ?? '',
    )
  );
}
