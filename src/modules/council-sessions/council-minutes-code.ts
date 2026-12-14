/** Mayor consecutivo de acta que se puede configurar. */
export const MAX_COUNCIL_MINUTES_NUMBER = 999_999;

const NUMBER_DIGITS = 3;

export interface CouncilMinutesCodeParts {
  year: number;
  number: number;
}

/** `ACTA-CA-AAAA-NNN`, p. ej. `ACTA-CA-2026-007` (los números mayores a 999 no se truncan). */
export const formatCouncilMinutesCode = ({
  year,
  number,
}: CouncilMinutesCodeParts): string =>
  `ACTA-CA-${year}-${String(number).padStart(NUMBER_DIGITS, '0')}`;
