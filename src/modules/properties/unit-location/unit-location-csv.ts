import {
  type CsvColumn,
  type CsvRowError,
  type ValidatedCsvRow,
} from '../../../shared/csv';
import {
  formatUnitLocation,
  unitLocationColumnKeys,
  unitLocationCsvColumns,
  type UnitLocationColumns,
  type UnitLocationScheme,
} from '../../tenants/unit-location-scheme';
import { duplicatedPropertyRows, type PropertyUnit } from '../property-key';

/**
 * Columnas de ubicación de un CSV según el esquema del conjunto («manzana» y
 * «casa», o solo «casa»). Lo comparten las cargas de estructura, coeficientes
 * y censo, para que todas lean y reporten la ubicación igual.
 */
export class UnitLocationCsv {
  readonly keys: UnitLocationColumns;

  constructor(readonly scheme: UnitLocationScheme) {
    this.keys = unitLocationColumnKeys(scheme);
  }

  /** Columnas de la plantilla; `purpose` completa la descripción («como está en la estructura»). */
  columns(purpose: string): CsvColumn[] {
    return unitLocationCsvColumns(this.scheme, purpose);
  }

  get unitColumn(): string {
    return this.keys.unit;
  }

  /** Propiedades del DTO (`section`, `unit`) → columna del CSV de la que salen. */
  get mapping(): Record<string, string> {
    return this.keys.section
      ? { section: this.keys.section, unit: this.keys.unit }
      : { unit: this.keys.unit };
  }

  /**
   * Completa la ubicación de las filas válidas: exige la agrupación cuando el
   * conjunto agrupa sus unidades y deja `section` en `null` cuando no. Con
   * `unique`, además marca las filas que repiten una unidad (el censo sí admite
   * varias filas por unidad: propietarios y arrendatarios).
   */
  normalize<T extends PropertyUnit>(
    rows: readonly ValidatedCsvRow<T>[],
    { unique }: { unique: boolean },
  ): { valid: ValidatedCsvRow<T>[]; errors: CsvRowError[] } {
    const errors: CsvRowError[] = [];
    const valid: ValidatedCsvRow<T>[] = [];
    for (const row of rows) {
      const section = this.keys.section ? (row.value.section ?? null) : null;
      if (this.keys.section && section === null) {
        errors.push({
          line: row.line,
          column: this.keys.section,
          message: `Falta el valor de «${this.scheme.sectionLabel}».`,
        });
        continue;
      }
      valid.push({ ...row, value: Object.assign(row.value, { section }) });
    }
    if (unique) {
      errors.push(
        ...duplicatedPropertyRows(valid, this.scheme, this.keys.unit),
      );
    }
    return { valid, errors };
  }

  /** Error de una fila cuya unidad no existe en la estructura del conjunto. */
  outsideStructure(line: number, unit: PropertyUnit): CsvRowError {
    return {
      line,
      column: this.keys.unit,
      message: `${formatUnitLocation(this.scheme, unit)} no está en la estructura del conjunto.`,
    };
  }
}
