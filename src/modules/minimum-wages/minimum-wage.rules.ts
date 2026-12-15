/** Límites del salario mínimo mensual legal vigente (SMMLV) que registra el SUPERADMIN. */
export const MINIMUM_WAGE_LIMITS = {
  minYear: 2000,
  maxYear: 2100,
  /** Pesos enteros: `numeric(14, 0)`. */
  amountDigits: 14,
  maxAmount: 99_999_999_999_999,
} as const;

export const isMinimumWageYear = (year: number): boolean =>
  Number.isInteger(year) &&
  year >= MINIMUM_WAGE_LIMITS.minYear &&
  year <= MINIMUM_WAGE_LIMITS.maxYear;

export const MINIMUM_WAGE_YEAR_ERROR = `El año debe estar entre ${MINIMUM_WAGE_LIMITS.minYear} y ${MINIMUM_WAGE_LIMITS.maxYear}.`;
