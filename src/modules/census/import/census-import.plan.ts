import type { CsvRowError } from '../../../shared/csv';
import type { PropertyRelation } from '../../properties/entities/property-occupant.entity';
import type { Property } from '../../properties/entities/property.entity';
import { propertyKey } from '../../properties/property-key';
import type { UnitLocationCsv } from '../../properties/unit-location/unit-location-csv';
import {
  type OccupantEntry,
  toMemberProfile,
  toOccupantDetails,
} from '../census-writer';
import type { PropertyPet } from '../entities/property-pet.entity';
import type { PropertyVehicle } from '../entities/property-vehicle.entity';
import { toPetValues } from '../pets/pet-values';
import type { UnitRecordValues } from '../unit-records/unit-records';
import { toVehicleValues } from '../vehicles/vehicle-values';
import type { CensusCsvRow } from './census-csv';
import {
  resolveUnitHousehold,
  type UnitHouseholdChanges,
} from './unit-household.plan';

/** Lo que la carga necesita saber del conjunto para validar las filas. */
export interface CensusImportContext {
  /** Inmuebles del conjunto por `propertyKey`. */
  properties: ReadonlyMap<string, Property>;
  /** Columnas de ubicación del conjunto (para reportar unidades inexistentes). */
  location: Pick<UnitLocationCsv, 'outsideStructure'>;
  /** Correos que pertenecen a usuarios de la plataforma (no pueden ir al censo). */
  platformEmails: ReadonlySet<string>;
  /** Relaciones ya registradas en cada inmueble (por id). */
  registeredRelations: ReadonlyMap<string, ReadonlySet<PropertyRelation>>;
  /** Placas registradas en el conjunto → inmueble al que pertenecen. */
  registeredPlates: ReadonlyMap<string, string>;
}

export interface CensusImportPlan {
  entries: OccupantEntry[];
  /** Ocupación e inmobiliaria resultantes de las unidades que cambian. */
  households: Map<string, UnitHouseholdChanges>;
  /** Vehículos que reemplazan los de cada unidad presente con vehículos en el archivo. */
  vehicles: Map<string, UnitRecordValues<PropertyVehicle>[]>;
  /** Mascotas que reemplazan las de cada unidad presente con mascotas en el archivo. */
  pets: Map<string, UnitRecordValues<PropertyPet>[]>;
}

const NO_RELATIONS: ReadonlySet<PropertyRelation> = new Set();

/**
 * Reglas entre filas del censo: la unidad debe existir; una persona no se
 * repite con la misma relación en la misma unidad; ocupación e inmobiliaria
 * son una sola por unidad y deben admitir a sus personas; una placa no se
 * repite en el archivo ni pertenece a otra unidad que el archivo no
 * reemplaza. Vehículos y mascotas reemplazan los de la unidad solo si el
 * archivo trae alguno de ese tipo para ella.
 */
export function planCensusImport(
  rows: readonly CensusCsvRow[],
  context: CensusImportContext,
): { plan: CensusImportPlan; errors: CsvRowError[] } {
  const errors: CsvRowError[] = [];
  const rowsByProperty = new Map<Property, CensusCsvRow[]>();
  for (const row of rows) {
    const property = context.properties.get(propertyKey(row.unit));
    if (!property) {
      errors.push(context.location.outsideStructure(row.line, row.unit));
      continue;
    }
    rowsByProperty.set(property, [
      ...(rowsByProperty.get(property) ?? []),
      row,
    ]);
  }

  const plan: CensusImportPlan = {
    entries: planPeople(rowsByProperty, context, errors),
    households: new Map(),
    vehicles: new Map(),
    pets: new Map(),
  };
  for (const [property, unitRows] of rowsByProperty) {
    const household = resolveUnitHousehold(
      property,
      unitRows,
      context.registeredRelations.get(property.id) ?? NO_RELATIONS,
      errors,
    );
    if (household && (household.occupancy || household.agency)) {
      plan.households.set(property.id, household);
    }
    collectUnitRecords(property.id, unitRows, plan);
  }
  errors.push(...plateErrors(rowsByProperty, plan, context));
  return { plan, errors };
}

function planPeople(
  rowsByProperty: ReadonlyMap<Property, CensusCsvRow[]>,
  context: CensusImportContext,
  errors: CsvRowError[],
): OccupantEntry[] {
  const entries: OccupantEntry[] = [];
  const seen = new Map<string, number>();
  for (const [property, unitRows] of rowsByProperty) {
    for (const { line, record } of unitRows) {
      if (record.type !== 'PERSON') continue;
      const { value } = record;
      if (context.platformEmails.has(value.email)) {
        errors.push({
          line,
          column: 'correo',
          message:
            'El correo pertenece a un usuario de la plataforma; usa otro correo.',
        });
        continue;
      }
      const key = JSON.stringify([property.id, value.email, value.relation]);
      const firstLine = seen.get(key);
      if (firstLine !== undefined) {
        errors.push({
          line,
          column: 'correo',
          message: `La misma persona y relación ya aparece en la fila ${firstLine} para esta unidad.`,
        });
        continue;
      }
      seen.set(key, line);
      entries.push({
        propertyId: property.id,
        relation: value.relation,
        email: value.email,
        profile: toMemberProfile(value),
        details: toOccupantDetails(value),
      });
    }
  }
  return entries;
}

function collectUnitRecords(
  propertyId: string,
  rows: readonly CensusCsvRow[],
  plan: CensusImportPlan,
): void {
  for (const { record } of rows) {
    if (record.type === 'VEHICLE') {
      plan.vehicles.set(propertyId, [
        ...(plan.vehicles.get(propertyId) ?? []),
        toVehicleValues(record.value),
      ]);
    } else if (record.type === 'PET') {
      plan.pets.set(propertyId, [
        ...(plan.pets.get(propertyId) ?? []),
        toPetValues(record.value),
      ]);
    }
  }
}

function plateErrors(
  rowsByProperty: ReadonlyMap<Property, CensusCsvRow[]>,
  plan: CensusImportPlan,
  context: CensusImportContext,
): CsvRowError[] {
  const errors: CsvRowError[] = [];
  const seen = new Map<string, number>();
  for (const [property, unitRows] of rowsByProperty) {
    for (const { line, record } of unitRows) {
      if (record.type !== 'VEHICLE' || !record.value.plate) continue;
      const { plate } = record.value;
      const firstLine = seen.get(plate);
      const owner = context.registeredPlates.get(plate);
      const message =
        firstLine !== undefined
          ? `La placa ${plate} ya aparece en la fila ${firstLine}.`
          : owner && owner !== property.id && !plan.vehicles.has(owner)
            ? `La placa ${plate} ya está registrada en otra unidad del conjunto.`
            : null;
      if (message) errors.push({ line, column: 'placa', message });
      else seen.set(plate, line);
    }
  }
  return errors;
}
