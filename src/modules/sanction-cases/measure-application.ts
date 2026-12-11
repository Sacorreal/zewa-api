import { formatLongDate } from '../sanction-documents/template-formatters';

export interface MeasurePeriod {
  startsOn: string;
  endsOn: string;
}

/**
 * Reglas del registro de una medida con duración (paso 5.7): no empieza antes
 * de quedar en firme la sanción (vencimiento del plazo judicial), no termina
 * antes de empezar y no se registra ya terminada. `null` si es válida.
 */
export function measurePeriodError(
  { startsOn, endsOn }: MeasurePeriod,
  {
    judicialDeadline,
    today,
  }: { judicialDeadline: string | null; today: string },
): string | null {
  if (judicialDeadline && startsOn <= judicialDeadline) {
    return `La medida no puede empezar antes de quedar en firme la sanción: debe iniciar después del ${formatLongDate(judicialDeadline)}.`;
  }
  if (endsOn < startsOn) {
    return 'La fecha de fin no puede ser anterior a la fecha de inicio.';
  }
  if (endsOn < today) {
    return 'La fecha de fin no puede ser anterior a hoy.';
  }
  return null;
}

/** Motivo que queda en el historial del expediente al registrar la medida. */
export const describeMeasurePeriod = ({ startsOn, endsOn }: MeasurePeriod) =>
  `Medida aplicada del ${formatLongDate(startsOn)} al ${formatLongDate(endsOn)}.`;
