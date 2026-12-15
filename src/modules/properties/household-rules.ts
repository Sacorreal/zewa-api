import { PropertyRelation } from './entities/property-occupant.entity';
import { PropertyOccupancy } from './entities/property.entity';

/**
 * Qué relaciones admite la ocupación de un inmueble: arrendatarios solo si
 * está arrendado y residentes salvo si está desocupado. Lo comparten el alta
 * manual, la carga masiva y el cambio de ocupación.
 */
export function relationAllowedBy(
  occupancy: PropertyOccupancy | null,
  relation: PropertyRelation,
): boolean {
  switch (relation) {
    case PropertyRelation.Lessee:
      return occupancy === PropertyOccupancy.Leased;
    case PropertyRelation.Resident:
      return occupancy !== PropertyOccupancy.Vacant;
    case PropertyRelation.Owner:
      return true;
  }
}

/** Por qué no se puede registrar la relación con la ocupación actual. */
export const RELATION_BLOCKED_BY_OCCUPANCY: Record<PropertyRelation, string> = {
  [PropertyRelation.Owner]: '',
  [PropertyRelation.Lessee]:
    'Marca el inmueble como arrendado antes de registrar arrendatarios.',
  [PropertyRelation.Resident]:
    'Un inmueble desocupado no tiene residentes; cambia la ocupación antes de registrarlos.',
};

/** Por qué no se puede cambiar la ocupación mientras existan esas relaciones. */
export const OCCUPANCY_BLOCKED_BY_RELATION: Record<PropertyRelation, string> = {
  [PropertyRelation.Owner]: '',
  [PropertyRelation.Lessee]:
    'El inmueble tiene arrendatarios registrados; retíralos antes de cambiar la ocupación.',
  [PropertyRelation.Resident]:
    'El inmueble tiene residentes registrados; retíralos antes de marcarlo desocupado.',
};
