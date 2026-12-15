/** Inmobiliaria que administra el inmueble («inmobiliaria SI/NO» del censo). */
export interface PropertyAgency {
  managedByAgency: boolean;
  agencyName: string | null;
}

/** Lo enviado: sin enviar se conserva; `agencyName: null` lo borra. */
export interface PropertyAgencyInput {
  managedByAgency?: boolean;
  agencyName?: string | null;
}

export const AGENCY_NAME_WITHOUT_AGENCY =
  'El nombre de la inmobiliaria solo aplica si el inmueble lo administra una inmobiliaria.';

/**
 * Combina lo enviado con lo registrado: un nombre sin marcar la inmobiliaria
 * la marca, y quitarla borra el nombre. Marcar «no» y enviar un nombre es un
 * error.
 */
export function resolveAgency(
  current: PropertyAgency,
  sent: PropertyAgencyInput,
): { agency: PropertyAgency } | { error: string } {
  if (sent.managedByAgency === false && sent.agencyName) {
    return { error: AGENCY_NAME_WITHOUT_AGENCY };
  }
  const managedByAgency =
    sent.managedByAgency ?? (sent.agencyName ? true : current.managedByAgency);
  if (!managedByAgency) {
    return { agency: { managedByAgency, agencyName: null } };
  }
  const agencyName =
    sent.agencyName === undefined ? current.agencyName : sent.agencyName;
  return { agency: { managedByAgency, agencyName } };
}
