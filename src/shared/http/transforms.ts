import { Transform } from 'class-transformer';
import { normalizeEmail } from '../../utils/email';

const mapString =
  (fn: (value: string) => string) =>
  ({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? fn(value) : value;

/** Recorta espacios al inicio y al final. */
export const Trim = () => Transform(mapString((value) => value.trim()));

/** Recorta espacios y pasa a mayúsculas (siglas y códigos). */
export const TrimUpper = () =>
  Transform(mapString((value) => value.trim().toUpperCase()));

/** Normaliza un correo (recorte + minúsculas) antes de validarlo. */
export const NormalizeEmail = () => Transform(mapString(normalizeEmail));

/** Convierte "true"/"false" de formularios multipart a booleano. */
export const ToBoolean = () =>
  Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  );

/** Recorta espacios y convierte el texto vacío en `null` (campo opcional que se puede borrar). */
export const TrimToNull = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  });

/**
 * Un campo multipart repetido llega como arreglo, pero si viene una sola vez
 * llega como texto: se normaliza a arreglo y se recorta cada valor.
 */
export const ToTrimmedArray = () =>
  Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null) return value;
    const values: unknown[] = Array.isArray(value) ? value : [value];
    return values.map((item) =>
      typeof item === 'string' ? item.trim() : item,
    );
  });

/** Lista en la consulta: `?keys=A,B` o `?keys=A&keys=B` → `['A', 'B']`; vacía → `undefined`. */
export const ToQueryList = () =>
  Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const values: unknown[] = Array.isArray(value) ? value : [value];
    return values
      .flatMap((item) => (typeof item === 'string' ? item.split(',') : [item]))
      .map((item) => (typeof item === 'string' ? item.trim() : item))
      .filter((item) => item !== '');
  });
