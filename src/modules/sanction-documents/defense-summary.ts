import { formatLongDate } from './template-formatters';

/**
 * [RESUMEN DESCARGOS] de la resolución de no sanción PSC: el escrito del
 * investigado o, sin descargos, la constancia de que no los presentó en el
 * término. `null` si no hay escrito ni fecha límite (falta la variable).
 */
export function defenseSummaryOf(
  statement: string | null | undefined,
  defenseDeadline: string | null,
): string | null {
  const text = statement?.trim();
  if (text)
    return `Que el investigado presentó los siguientes descargos: «${text}».`;
  if (!defenseDeadline) return null;
  return `Que vencido el término, el ${formatLongDate(defenseDeadline)}, el investigado no presentó descargos.`;
}
