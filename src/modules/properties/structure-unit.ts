import type { CsvColumn, CsvRowError } from '../../shared/csv';
import {
  locationSchemeOf,
  type Tenant,
} from '../tenants/entities/tenant.entity';
import { PARKINGS_PER_UNIT } from '../tenants/parkings-per-unit';
import {
  DEFAULT_UNIT_LOCATION_SCHEME,
  type UnitLocationScheme,
} from '../tenants/unit-location-scheme';
import { MONTHLY_FEE_COLUMN } from './monthly-fee-column';
import type { PropertyUnit } from './property-key';
import { UnitLocationCsv } from './unit-location/unit-location-csv';

const STRUCTURE_PURPOSE = 'de la unidad (p. ej. 1, A o 101)';

/** Cómo se lee la estructura de un conjunto: su esquema y sus parqueaderos por unidad. */
export interface StructureLayout {
  scheme: UnitLocationScheme;
  parkingsPerUnit: number;
}

export const DEFAULT_STRUCTURE_LAYOUT: StructureLayout = {
  scheme: DEFAULT_UNIT_LOCATION_SCHEME,
  parkingsPerUnit: PARKINGS_PER_UNIT.default,
};

export const structureLayoutOf = (
  tenant: Pick<Tenant, 'unitSectionLabel' | 'unitLabel' | 'parkingsPerUnit'>,
): StructureLayout => ({
  scheme: locationSchemeOf(tenant),
  parkingsPerUnit: tenant.parkingsPerUnit,
});

/** Parqueadero de una fila: `position` es su número de columna (1, 2...). */
export interface StructureParking {
  position: number;
  number: string;
  coefficient: number | null;
}

/** Datos de la unidad que trae la estructura (`null` = celda vacía). */
export interface StructureUnitValues {
  coefficient: number | null;
  monthlyFee: number | null;
}

/** Unidad de la estructura con su coeficiente, su expensa común y sus parqueaderos (opcionales). */
export type StructureUnit = PropertyUnit &
  StructureUnitValues & { parkings: StructureParking[] };

const UNIT_VALUE_FIELDS = [
  'coefficient',
  'monthlyFee',
] as const satisfies readonly (keyof StructureUnitValues)[];

/**
 * Cambios que una fila aplica a una unidad existente: solo las celdas con
 * valor y distinto del actual (la vacía conserva). `null` si no cambia nada.
 */
export function unitValueChanges(
  incoming: StructureUnitValues,
  current: StructureUnitValues,
): Partial<StructureUnitValues> | null {
  const changes: Partial<StructureUnitValues> = {};
  for (const field of UNIT_VALUE_FIELDS) {
    const value = incoming[field];
    if (value !== null && value !== current[field]) changes[field] = value;
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

/** Columnas de un parqueadero en el CSV. */
export interface ParkingColumns {
  position: number;
  number: string;
  coefficient: string;
}

/** Columnas del CSV de la estructura de un conjunto. */
export class StructureCsv {
  readonly location: UnitLocationCsv;

  constructor(readonly layout: StructureLayout) {
    this.location = new UnitLocationCsv(layout.scheme);
  }

  /** El coeficiente de la unidad toma su nombre del esquema (`coeficiente_apartamento`, `coeficiente_casa`). */
  get coefficientColumn(): string {
    return `coeficiente_${this.location.unitColumn}`;
  }

  get monthlyFeeColumn(): string {
    return MONTHLY_FEE_COLUMN.key;
  }

  /** Con un solo parqueadero, sin sufijo; con varios, `numero_parqueadero_1`, `_2`... */
  get parkingColumns(): ParkingColumns[] {
    const total = this.layout.parkingsPerUnit;
    return Array.from({ length: total }, (_, index) => {
      const suffix = total > 1 ? `_${index + 1}` : '';
      return {
        position: index + 1,
        number: `numero_parqueadero${suffix}`,
        coefficient: `coeficiente_parqueadero${suffix}`,
      };
    });
  }

  columns(): CsvColumn[] {
    const total = this.layout.parkingsPerUnit;
    return [
      ...this.location.columns(STRUCTURE_PURPOSE),
      {
        key: this.coefficientColumn,
        required: false,
        description: `Opcional. Coeficiente de copropiedad de la unidad (${this.layout.scheme.unitLabel}) en porcentaje, con máximo 6 decimales (p. ej. 0,452300).`,
      },
      MONTHLY_FEE_COLUMN,
      ...this.parkingColumns.flatMap(({ position, number, coefficient }) => {
        const which = total > 1 ? ` ${position}` : '';
        return [
          {
            key: number,
            required: false,
            description: `Opcional. Número del parqueadero${which} de la unidad (p. ej. 12 o P-12).`,
          },
          {
            key: coefficient,
            required: false,
            description: `Opcional. Coeficiente de copropiedad del parqueadero${which} en porcentaje; exige su número.`,
          },
        ];
      }),
    ];
  }
}

/** Celdas ya validadas de un parqueadero (`null` = vacía). */
export interface ParkingCells {
  number: string | null;
  coefficient: number | null;
}

/** Parqueadero de una fila: sus columnas y sus celdas validadas. */
export interface ParkingSlot {
  columns: ParkingColumns;
  cells: ParkingCells;
}

/**
 * Parqueaderos de una fila: descarta las columnas vacías y reporta el
 * coeficiente sin número y los números repetidos en la misma unidad.
 */
export function parkingsOfRow(
  line: number,
  slots: readonly ParkingSlot[],
): { parkings: StructureParking[]; errors: CsvRowError[] } {
  const parkings: StructureParking[] = [];
  const errors: CsvRowError[] = [];
  const seen = new Set<string>();
  for (const { columns, cells } of slots) {
    if (cells.number === null) {
      if (cells.coefficient !== null) {
        errors.push({
          line,
          column: columns.coefficient,
          message: 'El coeficiente del parqueadero exige su número.',
        });
      }
      continue;
    }
    if (seen.has(cells.number)) {
      errors.push({
        line,
        column: columns.number,
        message: `El parqueadero ${cells.number} está repetido en la unidad.`,
      });
      continue;
    }
    seen.add(cells.number);
    parkings.push({
      position: columns.position,
      number: cells.number,
      coefficient: cells.coefficient,
    });
  }
  return { parkings, errors };
}

/** Mismos parqueaderos, en la misma posición y con el mismo coeficiente. */
export function sameParkings(
  a: readonly StructureParking[],
  b: readonly StructureParking[],
): boolean {
  const byPosition = (list: readonly StructureParking[]) =>
    [...list].sort((x, y) => x.position - y.position);
  const [left, right] = [byPosition(a), byPosition(b)];
  return (
    left.length === right.length &&
    left.every(
      (parking, index) =>
        parking.position === right[index].position &&
        parking.number === right[index].number &&
        parking.coefficient === right[index].coefficient,
    )
  );
}
