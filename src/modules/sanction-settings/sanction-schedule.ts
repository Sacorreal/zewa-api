import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';

/**
 * Plazos (en días hábiles) del cronograma de los procesos sancionatorios de
 * un conjunto. Aplica a IPA y PSC; el de descargos es propio de cada tipo.
 */
export interface SanctionSchedule {
  /** [DIAS RESPUESTA CONSEJO]: descargos y recurso de reposición. */
  councilResponseDays: number;
  /** [DIAS MARGEN ANTES DEL VENCIMIENTO JUDICIAL]. */
  judicialMarginDays: number;
  /** [DIAS PARA PRESENTAR DESCARGOS] de IPA. */
  ipaDefenseDays: number;
  /** [DIAS PARA PRESENTAR DESCARGOS] de PSC. */
  pscDefenseDays: number;
  /** [DIAS IMPUGNACION RESOLUCION ANTE EL CONSEJO]. */
  appealDays: number;
  /** [DIAS CONCILIACION COMITE] (solo PSC con conciliación previa). */
  committeeConciliationDays: number;
}

export const DEFAULT_SANCTION_SCHEDULE: Readonly<SanctionSchedule> = {
  councilResponseDays: 15,
  judicialMarginDays: 5,
  ipaDefenseDays: 15,
  pscDefenseDays: 8,
  appealDays: 5,
  committeeConciliationDays: 10,
};

export const SANCTION_SCHEDULE_LIMITS = { min: 1, max: 60 } as const;

/**
 * Un mes calendario tiene como mínimo 18 días hábiles: si el plazo de
 * reposición más el margen llega a 18, el consejo podría quedarse sin días
 * para responder antes del vencimiento judicial.
 */
export const MIN_BUSINESS_DAYS_IN_MONTH = 18;

/** Mensaje del primer problema del cronograma, o `null` si es válido. */
export function scheduleError(schedule: SanctionSchedule): string | null {
  const outOfRange = Object.values(schedule).some(
    (days) =>
      !Number.isInteger(days) ||
      days < SANCTION_SCHEDULE_LIMITS.min ||
      days > SANCTION_SCHEDULE_LIMITS.max,
  );
  if (outOfRange) {
    return `Cada plazo debe ser un número entero de días hábiles entre ${SANCTION_SCHEDULE_LIMITS.min} y ${SANCTION_SCHEDULE_LIMITS.max}.`;
  }
  if (
    schedule.appealDays + schedule.judicialMarginDays >=
    MIN_BUSINESS_DAYS_IN_MONTH
  ) {
    return `Los días para presentar la reposición más el margen antes del vencimiento judicial deben sumar menos de ${MIN_BUSINESS_DAYS_IN_MONTH}: un mes tiene como mínimo ${MIN_BUSINESS_DAYS_IN_MONTH} días hábiles y el consejo podría quedarse sin tiempo para responder.`;
  }
  return null;
}

/**
 * Plazos que se copian al expediente cuando se abre el proceso: un cambio
 * posterior del cronograma no altera los procesos abiertos.
 */
export interface CaseTerms {
  defenseTermDays: number;
  appealTermDays: number;
  councilResponseDays: number;
  judicialMarginDays: number;
}

export const caseTermsOf = (
  schedule: SanctionSchedule,
  type: SanctionProcessType,
): CaseTerms => ({
  defenseTermDays:
    type === SanctionProcessType.AssemblyParticipation
      ? schedule.ipaDefenseDays
      : schedule.pscDefenseDays,
  appealTermDays: schedule.appealDays,
  councilResponseDays: schedule.councilResponseDays,
  judicialMarginDays: schedule.judicialMarginDays,
});
