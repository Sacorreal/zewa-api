import { Transform } from 'class-transformer';
import { normalizeKey } from '../../../shared/csv';
import { PropertyOccupancy } from '../entities/property.entity';
import { PropertyRelation } from '../entities/property-occupant.entity';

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
};

/** Traduce el alias; si no existe, deja el valor para que `@IsEnum` lo rechace. */
const fromAliases =
  <T>(aliases: Record<string, T>) =>
  ({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? (aliases[normalizeKey(value)] ?? value) : value;

export const ToOccupancy = () => Transform(fromAliases(OCCUPANCY_ALIASES));
export const ToRelation = () => Transform(fromAliases(RELATION_ALIASES));
