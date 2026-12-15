import type { CsvRowError } from '../../../shared/csv';
import { PropertyRelation } from '../../properties/entities/property-occupant.entity';
import {
  type Property,
  PropertyOccupancy,
} from '../../properties/entities/property.entity';
import { relationAllowedBy } from '../../properties/household-rules';
import {
  type PropertyAgency,
  resolveAgency,
} from '../../properties/property-agency';
import type { CensusCsvRow } from './census-csv';

/** Cambios de la unidad que deja la carga (sin cambios: no se tocan). */
export interface UnitHouseholdChanges {
  occupancy?: PropertyOccupancy;
  agency?: PropertyAgency;
}

const OCCUPANCY_LABELS: Record<PropertyOccupancy, string> = {
  [PropertyOccupancy.OwnerOccupied]: 'habitado por el propietario',
  [PropertyOccupancy.Leased]: 'arrendado',
  [PropertyOccupancy.Vacant]: 'desocupado',
};

const RELATION_PLURALS: Partial<Record<PropertyRelation, string>> = {
  [PropertyRelation.Lessee]: 'arrendatarios',
  [PropertyRelation.Resident]: 'residentes',
};

/**
 * Ocupación e inmobiliaria de una unidad según sus filas: los valores
 * explícitos deben coincidir entre filas. Sin `ocupacion` pero con personas,
 * se deriva (con arrendatarios es arrendado; si no, se conserva la registrada
 * o queda habitado por el propietario). La ocupación resultante debe admitir
 * a las personas del archivo y a las ya registradas (`relationAllowedBy`).
 */
export function resolveUnitHousehold(
  property: Property,
  rows: readonly CensusCsvRow[],
  registeredRelations: ReadonlySet<PropertyRelation>,
  errors: CsvRowError[],
): UnitHouseholdChanges | null {
  const occupancy = explicitValue(rows, 'occupancy', 'ocupacion', errors);
  const managedByAgency = explicitValue(
    rows,
    'managedByAgency',
    'inmobiliaria',
    errors,
  );
  const agencyName = explicitValue(
    rows,
    'agencyName',
    'nombre_inmobiliaria',
    errors,
  );
  if (!occupancy.ok || !managedByAgency.ok || !agencyName.ok) return null;

  const changes: UnitHouseholdChanges = {};
  if (managedByAgency.value !== undefined || agencyName.value !== undefined) {
    const resolved = resolveAgency(property, {
      managedByAgency: managedByAgency.value,
      agencyName: agencyName.value,
    });
    if ('error' in resolved) {
      errors.push({
        line: agencyName.line ?? managedByAgency.line,
        column: 'nombre_inmobiliaria',
        message: resolved.error,
      });
      return null;
    }
    changes.agency = resolved.agency;
  }

  const personRows = rows.flatMap((row) =>
    row.record.type === 'PERSON'
      ? [{ line: row.line, relation: row.record.value.relation }]
      : [],
  );
  const hasLessees =
    personRows.some(({ relation }) => relation === PropertyRelation.Lessee) ||
    registeredRelations.has(PropertyRelation.Lessee);
  const resolved =
    occupancy.value ??
    (personRows.length === 0
      ? undefined
      : hasLessees
        ? PropertyOccupancy.Leased
        : (property.occupancy ?? PropertyOccupancy.OwnerOccupied));
  if (resolved !== undefined) changes.occupancy = resolved;

  const effective = resolved ?? property.occupancy;
  const blockedRow = personRows.find(
    ({ relation }) => !relationAllowedBy(effective, relation),
  );
  const blockedRegistered = [...registeredRelations].find(
    (relation) => !relationAllowedBy(effective, relation),
  );
  const blocked = blockedRow?.relation ?? blockedRegistered;
  if (blocked && effective) {
    const plural = RELATION_PLURALS[blocked] ?? 'personas';
    errors.push({
      line: blockedRow?.line ?? occupancy.line ?? rows[0]?.line,
      column: 'ocupacion',
      message: blockedRow
        ? `Hay ${plural}, pero la ocupación del inmueble es «${OCCUPANCY_LABELS[effective]}».`
        : `El inmueble ya tiene ${plural} registrados; no puede quedar «${OCCUPANCY_LABELS[effective]}».`,
    });
    return null;
  }
  return changes;
}

type UnitField = 'occupancy' | 'managedByAgency' | 'agencyName';

/** Único valor explícito de la columna entre las filas de la unidad. */
function explicitValue<F extends UnitField>(
  rows: readonly CensusCsvRow[],
  field: F,
  column: string,
  errors: CsvRowError[],
):
  | { ok: true; value: CensusCsvRow['unit'][F] | undefined; line?: number }
  | { ok: false } {
  const explicit = rows.filter(({ unit }) => unit[field] != null);
  const [first] = explicit;
  const conflicting = explicit.find(
    ({ unit }) => unit[field] !== first?.unit[field],
  );
  if (first && conflicting) {
    errors.push({
      line: conflicting.line,
      column,
      message: `El valor no coincide con el de la fila ${first.line} para la misma unidad.`,
    });
    return { ok: false };
  }
  return { ok: true, value: first?.unit[field], line: first?.line };
}
