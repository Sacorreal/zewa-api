import type { CsvRowError, ValidatedCsvRow } from '../../shared/csv';
import type { Property } from './entities/property.entity';

export type PropertyUnit = Pick<Property, 'tower' | 'unit'>;

/** Torre y apartamento ya normalizados identifican el inmueble dentro del conjunto. */
export const propertyKey = ({ tower, unit }: PropertyUnit): string =>
  JSON.stringify([tower, unit]);

export const propertyLabel = ({ tower, unit }: PropertyUnit): string =>
  `Torre ${tower} - Apto ${unit}`;

/** Torre y apartamento en orden natural (`2` antes que `10`). */
export const compareByProperty = (a: PropertyUnit, b: PropertyUnit): number =>
  naturalCompare(a.tower, b.tower) || naturalCompare(a.unit, b.unit);

const naturalCompare = (a: string, b: string): number =>
  a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

/** Filas de un CSV que repiten torre y apartamento de una fila anterior. */
export function duplicatedPropertyRows<T extends PropertyUnit>(
  rows: readonly ValidatedCsvRow<T>[],
): CsvRowError[] {
  const firstLineByKey = new Map<string, number>();
  const errors: CsvRowError[] = [];
  for (const { line, value } of rows) {
    const key = propertyKey(value);
    const firstLine = firstLineByKey.get(key);
    if (firstLine === undefined) {
      firstLineByKey.set(key, line);
    } else {
      errors.push({
        line,
        column: 'apartamento',
        message: `El inmueble ${propertyLabel(value)} ya aparece en la fila ${firstLine}.`,
      });
    }
  }
  return errors;
}
