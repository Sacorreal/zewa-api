import type { SelectQueryBuilder } from 'typeorm';
import { PropertyOccupancy } from './entities/property.entity';
import {
  OccupantStatus,
  PropertyOccupant,
  PropertyRelation,
} from './entities/property-occupant.entity';

export const PROPERTY_STATUSES = ['PENDING', 'CONFIRMED'] as const;
/**
 * Estado del censo de un inmueble. No se guarda: se deriva de sus relaciones.
 * CONFIRMED exige al menos un propietario, todas las relaciones confirmadas
 * y, si está arrendado, al menos un arrendatario.
 */
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

const COUNTS = 'counts';

export const OWNERS_SQL = `COALESCE(${COUNTS}.owners, 0)`;
export const LESSEES_SQL = `COALESCE(${COUNTS}.lessees, 0)`;
export const RESIDENTS_SQL = `COALESCE(${COUNTS}.residents, 0)`;
const PENDING_SQL = `COALESCE(${COUNTS}.pending, 0)`;

/** Única definición de la regla del estado (listado, detalle y resumen). */
export const IS_CONFIRMED_SQL = `(${OWNERS_SQL} > 0 AND ${PENDING_SQL} = 0 AND (property.occupancy IS DISTINCT FROM '${PropertyOccupancy.Leased}' OR ${LESSEES_SQL} > 0))`;

export const STATUS_SQL = `CASE WHEN ${IS_CONFIRMED_SQL} THEN 'CONFIRMED' ELSE 'PENDING' END`;

/**
 * Une a `property` los conteos de sus relaciones. Los valores de los enums
 * son constantes del código, no datos del cliente.
 */
export function joinOccupantCounts<T extends object>(
  query: SelectQueryBuilder<T>,
): SelectQueryBuilder<T> {
  return query.leftJoin(
    (counts) =>
      counts
        .select('o.property_id', 'property_id')
        .addSelect(
          `COUNT(*) FILTER (WHERE o.relation = '${PropertyRelation.Owner}')::int`,
          'owners',
        )
        .addSelect(
          `COUNT(*) FILTER (WHERE o.relation = '${PropertyRelation.Lessee}')::int`,
          'lessees',
        )
        .addSelect(
          `COUNT(*) FILTER (WHERE o.relation = '${PropertyRelation.Resident}')::int`,
          'residents',
        )
        .addSelect(
          `COUNT(*) FILTER (WHERE o.status = '${OccupantStatus.Pending}')::int`,
          'pending',
        )
        .from(PropertyOccupant, 'o')
        .groupBy('o.property_id'),
    COUNTS,
    `${COUNTS}.property_id = property.id`,
  );
}
