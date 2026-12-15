import { Transform } from 'class-transformer';
import { normalizeKey } from '../../../shared/csv';
import { PropertyOccupancy } from '../entities/property.entity';
import {
  HouseholdKinship,
  PropertyRelation,
} from '../entities/property-occupant.entity';

/**
 * Valores aceptados en formularios y en el CSV (en español, como en el censo
 * en Excel, o el valor del enum). Las claves van normalizadas con `normalizeKey`.
 */
const OCCUPANCY_ALIASES: Record<string, PropertyOccupancy> = {
  owner_occupied: PropertyOccupancy.OwnerOccupied,
  propietario: PropertyOccupancy.OwnerOccupied,
  habitado_por_propietario: PropertyOccupancy.OwnerOccupied,
  leased: PropertyOccupancy.Leased,
  arrendatario: PropertyOccupancy.Leased,
  arrendado: PropertyOccupancy.Leased,
  vacant: PropertyOccupancy.Vacant,
  desocupado: PropertyOccupancy.Vacant,
};

const RELATION_ALIASES: Record<string, PropertyRelation> = {
  owner: PropertyRelation.Owner,
  propietario: PropertyRelation.Owner,
  propietaria: PropertyRelation.Owner,
  lessee: PropertyRelation.Lessee,
  arrendatario: PropertyRelation.Lessee,
  arrendataria: PropertyRelation.Lessee,
  inquilino: PropertyRelation.Lessee,
  inquilina: PropertyRelation.Lessee,
  resident: PropertyRelation.Resident,
  residente: PropertyRelation.Resident,
  habitante: PropertyRelation.Resident,
};

const KINSHIP_ALIASES: Record<string, HouseholdKinship> = {
  spouse: HouseholdKinship.Spouse,
  conyuge: HouseholdKinship.Spouse,
  esposo: HouseholdKinship.Spouse,
  esposa: HouseholdKinship.Spouse,
  companero: HouseholdKinship.Spouse,
  companera: HouseholdKinship.Spouse,
  child: HouseholdKinship.Child,
  hijo: HouseholdKinship.Child,
  hija: HouseholdKinship.Child,
  parent: HouseholdKinship.Parent,
  padre: HouseholdKinship.Parent,
  madre: HouseholdKinship.Parent,
  sibling: HouseholdKinship.Sibling,
  hermano: HouseholdKinship.Sibling,
  hermana: HouseholdKinship.Sibling,
  grandchild: HouseholdKinship.Grandchild,
  nieto: HouseholdKinship.Grandchild,
  nieta: HouseholdKinship.Grandchild,
  other_relative: HouseholdKinship.OtherRelative,
  otro_familiar: HouseholdKinship.OtherRelative,
  familiar: HouseholdKinship.OtherRelative,
  non_relative: HouseholdKinship.NonRelative,
  no_familiar: HouseholdKinship.NonRelative,
  ninguno: HouseholdKinship.NonRelative,
};

const YES_NO_ALIASES: Record<string, boolean> = {
  si: true,
  s: true,
  true: true,
  no: false,
  n: false,
  false: false,
};

/** Traduce el alias; si no existe, deja el valor para que `@IsEnum` lo rechace. */
export const fromAliases =
  <T>(aliases: Record<string, T>) =>
  ({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? (aliases[normalizeKey(value)] ?? value) : value;

export const ToOccupancy = () => Transform(fromAliases(OCCUPANCY_ALIASES));
export const ToRelation = () => Transform(fromAliases(RELATION_ALIASES));
export const ToKinship = () => Transform(fromAliases(KINSHIP_ALIASES));
/** `SI`/`NO` del formato del censo (o booleano); vacío → `undefined`. */
export const ToYesNo = () =>
  Transform(({ value }: { value: unknown }) =>
    value === '' ? undefined : fromAliases(YES_NO_ALIASES)({ value }),
  );
