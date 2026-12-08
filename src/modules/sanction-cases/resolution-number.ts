const PAD = 3;

/** `RES-[AÑO]-[CONSECUTIVO]`, p. ej. `RES-2026-007`. */
export const formatResolutionNumber = (year: number, number: number): string =>
  `RES-${year}-${String(number).padStart(PAD, '0')}`;
