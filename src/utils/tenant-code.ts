/** Sigla del conjunto (NDP): de 2 a 10 letras o números, en mayúsculas. */
export const TENANT_CODE_PATTERN = /^[A-Z0-9]{2,10}$/;

export const TENANT_CODE_MESSAGE =
  'La sigla debe tener entre 2 y 10 letras o números, sin espacios ni símbolos.';

export const normalizeTenantCode = (value: string): string =>
  value.trim().toUpperCase();
