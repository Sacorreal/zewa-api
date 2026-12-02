import type { CsvRowError, ValidatedCsvRow } from '../../shared/csv';
import {
  formatUnitLocation,
  type UnitLocation,
  type UnitLocationScheme,
} from '../tenants/unit-location-scheme';

export type PropertyUnit = UnitLocation;

/** Agrupación y unidad ya normalizadas identifican el inmueble dentro del conjunto. */
export const propertyKey = ({ section, unit }: PropertyUnit): string =>
  JSON.stringify([section, unit]);

/** Agrupación y unidad en orden natural (`2` antes que `10`). */
export const compareByProperty = (a: PropertyUnit, b: PropertyUnit): number =>
  naturalCompare(a.section ?? '', b.section ?? '') ||
  naturalCompare(a.unit, b.unit);

const naturalCompare = (a: string, b: string): number =>
  a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

/** Filas de un CSV que repiten la ubicación de una fila anterior. */
export function duplicatedPropertyRows<T extends PropertyUnit>(
  rows: readonly ValidatedCsvRow<T>[],
  scheme: UnitLocationScheme,
  unitColumn: string,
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
        column: unitColumn,
        message: `${formatUnitLocation(scheme, value)} ya aparece en la fila ${firstLine}.`,
      });
    }
  }
  return errors;
}
