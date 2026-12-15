import type { PropertyOccupant } from './entities/property-occupant.entity';
import type { Property } from './entities/property.entity';
import type { OccupantView } from './properties.views';

/** Relaciones que debe traer la consulta para armar la vista. */
export const OCCUPANT_VIEW_RELATIONS = {
  property: true,
  membership: { user: true },
} as const;

export function toOccupantView(
  occupant: PropertyOccupant,
  property:
    Pick<Property, 'id' | 'section' | 'unit'> | undefined = occupant.property,
): OccupantView {
  const { membership } = occupant;
  if (!membership?.user || !property) {
    throw new Error(
      'toOccupantView requiere la membresía, su usuario y el inmueble.',
    );
  }
  return {
    id: occupant.id,
    relation: occupant.relation,
    status: occupant.status,
    email: membership.user.email,
    firstName: membership.firstName,
    lastName: membership.lastName,
    documentType: membership.documentType,
    documentNumber: membership.documentNumber,
    phone: membership.phone,
    landlinePhone: membership.landlinePhone,
    alternatePhone: membership.alternatePhone,
    birthDate: membership.birthDate,
    arrivalOn: occupant.arrivalOn,
    kinship: occupant.kinship,
    property: {
      id: property.id,
      section: property.section,
      unit: property.unit,
    },
  };
}
