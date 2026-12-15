import { PropertyRelation } from '../properties/entities/property-occupant.entity';

/** Datos de la relación con el inmueble que dependen de su tipo. */
export type RelationDetailField = 'arrivalOn' | 'kinship';

/** Qué datos admite cada relación: llegada para arrendatarios y residentes; parentesco, solo residentes. */
export const RELATION_DETAIL_FIELDS: Record<
  PropertyRelation,
  readonly RelationDetailField[]
> = {
  [PropertyRelation.Owner]: [],
  [PropertyRelation.Lessee]: ['arrivalOn'],
  [PropertyRelation.Resident]: ['arrivalOn', 'kinship'],
};

const NOT_APPLICABLE: Record<RelationDetailField, string> = {
  arrivalOn: 'La fecha de llegada solo aplica a arrendatarios y residentes.',
  kinship: 'El parentesco solo aplica a residentes.',
};

/** Primer dato que la relación no admite, con su mensaje; `null` si todo aplica. */
export function relationDetailsError(
  relation: PropertyRelation,
  details: Partial<Record<RelationDetailField, unknown>>,
): { field: RelationDetailField; message: string } | null {
  const allowed = RELATION_DETAIL_FIELDS[relation];
  const field = (Object.keys(NOT_APPLICABLE) as RelationDetailField[]).find(
    (key) => details[key] != null && !allowed.includes(key),
  );
  return field ? { field, message: NOT_APPLICABLE[field] } : null;
}
