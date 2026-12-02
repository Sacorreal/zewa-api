import type { CsvRowError, ValidatedCsvRow } from '../../shared/csv';
import { propertyKey } from '../properties/property-key';
import type { UnitLocationCsv } from '../properties/unit-location/unit-location-csv';
import { PropertyRelation } from '../properties/entities/property-occupant.entity';
import {
  type Property,
  PropertyOccupancy,
} from '../properties/entities/property.entity';
import { type OccupantEntry, toMemberProfile } from './census-writer';
import type { CensusRowDto } from './dto/occupant.dto';

/** Lo que la carga necesita saber del conjunto para validar las filas. */
export interface CensusImportContext {
  /** Inmuebles del conjunto por `propertyKey`. */
  properties: ReadonlyMap<string, Property>;
  /** Columnas de ubicación del conjunto (para reportar unidades inexistentes). */
  location: Pick<UnitLocationCsv, 'outsideStructure'>;
  /** Correos que pertenecen a usuarios de la plataforma (no pueden ir al censo). */
  platformEmails: ReadonlySet<string>;
  /** Inmuebles que ya tienen arrendatarios registrados. */
  propertiesWithLessees: ReadonlySet<string>;
}

export interface CensusImportPlan {
  entries: OccupantEntry[];
  /** Ocupación resultante de cada inmueble presente en el archivo. */
  occupancy: Map<string, PropertyOccupancy>;
}

type CensusRow = ValidatedCsvRow<CensusRowDto>;

const OCCUPANCY_LABELS: Record<PropertyOccupancy, string> = {
  [PropertyOccupancy.OwnerOccupied]: 'habitado por el propietario',
  [PropertyOccupancy.Leased]: 'arrendado',
  [PropertyOccupancy.Vacant]: 'desocupado',
};

/**
 * Reglas entre filas del censo: el inmueble debe existir, una persona no se
 * repite con la misma relación en el mismo inmueble, la ocupación es una sola
 * por inmueble y solo un inmueble arrendado tiene arrendatarios. Sin
 * `ocupacion`, se deriva: con arrendatarios es arrendado; si no, se conserva
 * la registrada o queda habitado por el propietario.
 */
export function planCensusImport(
  rows: readonly CensusRow[],
  context: CensusImportContext,
): { plan: CensusImportPlan; errors: CsvRowError[] } {
  const errors: CsvRowError[] = [];
  const rowsByProperty = new Map<Property, CensusRow[]>();
  const seen = new Map<string, number>();

  for (const row of rows) {
    const { line, value } = row;
    const property = context.properties.get(propertyKey(value));
    if (!property) {
      errors.push(context.location.outsideStructure(line, value));
      continue;
    }
    if (context.platformEmails.has(value.email)) {
      errors.push({
        line,
        column: 'correo',
        message:
          'El correo pertenece a un usuario de la plataforma; usa otro correo.',
      });
      continue;
    }
    const duplicateKey = JSON.stringify([
      property.id,
      value.email,
      value.relation,
    ]);
    const firstLine = seen.get(duplicateKey);
    if (firstLine !== undefined) {
      errors.push({
        line,
        column: 'correo',
        message: `La misma persona y relación ya aparece en la fila ${firstLine} para este inmueble.`,
      });
      continue;
    }
    seen.set(duplicateKey, line);
    rowsByProperty.set(property, [
      ...(rowsByProperty.get(property) ?? []),
      row,
    ]);
  }

  const occupancy = new Map<string, PropertyOccupancy>();
  for (const [property, propertyRows] of rowsByProperty) {
    const resolved = resolveOccupancy(property, propertyRows, context, errors);
    if (resolved) occupancy.set(property.id, resolved);
  }

  const entries = [...rowsByProperty].flatMap(([property, propertyRows]) =>
    propertyRows.map(({ value }) => ({
      propertyId: property.id,
      relation: value.relation,
      email: value.email,
      profile: toMemberProfile(value),
    })),
  );
  return { plan: { entries, occupancy }, errors };
}

function resolveOccupancy(
  property: Property,
  rows: readonly CensusRow[],
  context: CensusImportContext,
  errors: CsvRowError[],
): PropertyOccupancy | null {
  const explicit = rows.filter(({ value }) => value.occupancy !== undefined);
  const [first] = explicit;
  const conflicting = explicit.find(
    ({ value }) => value.occupancy !== first?.value.occupancy,
  );
  if (first && conflicting) {
    errors.push({
      line: conflicting.line,
      column: 'ocupacion',
      message: `La ocupación no coincide con la de la fila ${first.line} para el mismo inmueble.`,
    });
    return null;
  }

  const lesseeRows = rows.filter(
    ({ value }) => value.relation === PropertyRelation.Lessee,
  );
  const hasLessees =
    lesseeRows.length > 0 || context.propertiesWithLessees.has(property.id);
  const resolved =
    first?.value.occupancy ??
    (hasLessees
      ? PropertyOccupancy.Leased
      : (property.occupancy ?? PropertyOccupancy.OwnerOccupied));

  if (resolved !== PropertyOccupancy.Leased && hasLessees) {
    const [lesseeRow] = lesseeRows;
    errors.push({
      line: lesseeRow?.line ?? first?.line,
      column: 'ocupacion',
      message: lesseeRow
        ? `Hay arrendatarios, pero la ocupación del inmueble es «${OCCUPANCY_LABELS[resolved]}».`
        : `El inmueble ya tiene arrendatarios registrados; no puede quedar «${OCCUPANCY_LABELS[resolved]}».`,
    });
    return null;
  }
  return resolved;
}
