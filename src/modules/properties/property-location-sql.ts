/**
 * Búsqueda por ubicación sobre el alias de `properties`: coincide con la
 * agrupación, la unidad o «agrupación unidad» (`concat_ws` omite la agrupación nula).
 */
export const propertyLocationSearchSql = (alias = 'property'): string =>
  `(${alias}.section ILIKE :search OR ${alias}.unit ILIKE :search OR concat_ws(' ', ${alias}.section, ${alias}.unit) ILIKE :search)`;
