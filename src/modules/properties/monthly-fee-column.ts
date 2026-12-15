import type { CsvColumn } from '../../shared/csv';

/** Expensa común en los CSV de la estructura (SUPERADMIN) y de inmuebles (administrador). */
export const MONTHLY_FEE_COLUMN: CsvColumn = {
  key: 'expensa_comun',
  required: false,
  description:
    'Opcional. Expensa común mensual en pesos, sin decimales (p. ej. 350000 o 350.000); vacío conserva el valor actual.',
};
