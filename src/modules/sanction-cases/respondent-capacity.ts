/** Calidad de los responsables del proceso ([CALIDAD RESPONSABLE]). */
export enum RespondentCapacity {
  Lessee = 'LESSEE',
  Owner = 'OWNER',
}

export interface RespondentNames {
  capacity: RespondentCapacity;
  names: readonly string[];
}

/** [CALIDAD RESPONSABLE]: «arrendatario», «propietarios»... */
export function describeRespondentCapacity({
  capacity,
  names,
}: RespondentNames): string {
  const singular =
    capacity === RespondentCapacity.Lessee ? 'arrendatario' : 'propietario';
  return names.length > 1 ? `${singular}s` : singular;
}
