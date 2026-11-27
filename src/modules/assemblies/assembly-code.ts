const NUMBER_DIGITS = 3;

/** Código visible del expediente: `ASM-<año de celebración>-<consecutivo>`. */
export function formatAssemblyCode(heldOn: string, number: number): string {
  return `ASM-${heldOn.slice(0, 4)}-${String(number).padStart(NUMBER_DIGITS, '0')}`;
}

/** Misma regla en SQL, para buscar por código (`alias` = alias de la tabla `assemblies`). */
export const assemblyCodeSql = (alias: string): string =>
  `('ASM-' || to_char(${alias}.held_on, 'YYYY') || '-' || lpad(${alias}.number::text, ${NUMBER_DIGITS}, '0'))`;
