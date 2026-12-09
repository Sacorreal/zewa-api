import {
  addBusinessDays,
  addCalendarMonthsToBusinessDay,
  businessDaysUntil,
  subtractBusinessDays,
} from '../../utils/business-days';
import { SanctionProcessStatus as S } from '../sanction-processes/entities/sanction-process.entity';
import type { CaseTerms } from '../sanction-settings/sanction-schedule';
import type { SanctionCaseFile } from './entities/sanction-case-file.entity';

/** Meses calendario del plazo para impugnar ante el juez (Ley 675, art. 62). */
export const JUDICIAL_TERM_MONTHS = 1;
/** Días hábiles antes de la fecha límite en que se recuerda al propietario. */
export const DEFENSE_REMINDER_BUSINESS_DAYS = 2;

/** Fechas que fija la notificación de la citación a descargos. */
export function defenseDeadlines(notifiedOn: string, terms: CaseTerms) {
  const defenseDeadline = addBusinessDays(notifiedOn, terms.defenseTermDays);
  return {
    summonsNotifiedOn: notifiedOn,
    defenseDeadline,
    /** Corre desde la fecha límite aunque los descargos lleguen antes. */
    councilDefenseResponseDeadline: addBusinessDays(
      defenseDeadline,
      terms.councilResponseDays,
    ),
  };
}

/**
 * Mes calendario para impugnar ante el juez (art. 62) y fecha de cargue al día
 * hábil siguiente. Corre desde la notificación de la resolución si no hay
 * reposición, o desde la notificación de la respuesta del Consejo si la hubo.
 */
export function judicialDeadlines(startsOn: string) {
  const judicialDeadline = addCalendarMonthsToBusinessDay(
    startsOn,
    JUDICIAL_TERM_MONTHS,
  );
  return {
    judicialDeadline,
    accountingChargeOn: addBusinessDays(judicialDeadline, 1),
  };
}

/** Fechas que fija la notificación de la resolución de sanción. */
export function resolutionDeadlines(notifiedOn: string, terms: CaseTerms) {
  return {
    resolutionNotifiedOn: notifiedOn,
    appealDeadline: addBusinessDays(notifiedOn, terms.appealTermDays),
    ...judicialDeadlines(notifiedOn),
  };
}

/** Plazo del Consejo para resolver la reposición, desde su presentación. */
export const councilAppealDeadline = (
  appealFiledOn: string,
  terms: CaseTerms,
): string => addBusinessDays(appealFiledOn, terms.councilResponseDays);

type CaseDates = Pick<
  SanctionCaseFile,
  | 'defenseDeadline'
  | 'councilDefenseResponseDeadline'
  | 'appealDeadline'
  | 'councilResponseDeadline'
  | 'judicialDeadline'
  | 'accountingChargeOn'
>;

interface TimedStage {
  deadlineOf: (dates: CaseDates) => string | null;
  /** Estado al que pasa si vence. */
  nextStatus: S;
  label: string;
  /** El paso ocurre el mismo día de la fecha (cargue) y no al día siguiente. */
  dueOnDeadline?: boolean;
}

/** Etapas con temporizador: qué fecha controla cada estado y a dónde lleva. */
const TIMED_STAGES: Partial<Record<S, TimedStage>> = {
  [S.AwaitingDefense]: {
    deadlineOf: (dates) => dates.defenseDeadline,
    nextStatus: S.AwaitingResolution,
    label: 'Plazo del propietario para presentar descargos',
  },
  [S.DefenseReview]: {
    deadlineOf: (dates) => dates.councilDefenseResponseDeadline,
    nextStatus: S.ExpiredTerms,
    label: 'Plazo del Consejo para decidir sobre los descargos',
  },
  [S.AwaitingResolution]: {
    deadlineOf: (dates) => dates.councilDefenseResponseDeadline,
    nextStatus: S.ExpiredTerms,
    label: 'Plazo del Consejo para expedir la resolución',
  },
  [S.AppealWindow]: {
    deadlineOf: (dates) => dates.appealDeadline,
    nextStatus: S.JudicialWindow,
    label: 'Plazo del propietario para presentar la reposición',
  },
  [S.AppealReview]: {
    deadlineOf: (dates) => dates.councilResponseDeadline,
    nextStatus: S.ExpiredTerms,
    label: 'Plazo del Consejo para resolver la reposición',
  },
  [S.JudicialWindow]: {
    deadlineOf: (dates) => dates.judicialDeadline,
    nextStatus: S.JudicialInquiry,
    label: 'Plazo para impugnar la sanción ante el juez civil',
  },
  [S.Firm]: {
    deadlineOf: (dates) => dates.accountingChargeOn,
    nextStatus: S.ChargeOrdered,
    label: 'Fecha de cargue en contabilidad',
    dueOnDeadline: true,
  },
};

export interface CaseTimer {
  label: string;
  deadline: string;
  businessDaysLeft: number;
  nextStatus: S;
}

/** Temporizador del expediente; `null` si su estado no corre contra una fecha. */
export function caseTimer(
  status: S,
  dates: CaseDates,
  today: string,
): CaseTimer | null {
  const stage = TIMED_STAGES[status];
  const deadline = stage?.deadlineOf(dates);
  if (!stage || !deadline) return null;
  return {
    label: stage.label,
    deadline,
    businessDaysLeft: businessDaysUntil(today, deadline),
    nextStatus: stage.nextStatus,
  };
}

/** ¿Venció hoy la etapa? Los plazos vencen al terminar el día de la fecha. */
export function isStageDue(
  status: S,
  dates: CaseDates,
  today: string,
): boolean {
  const stage = TIMED_STAGES[status];
  const deadline = stage?.deadlineOf(dates);
  if (!stage || !deadline) return false;
  return stage.dueOnDeadline ? today >= deadline : today > deadline;
}

/** Estados que revisa el temporizador. */
export const TIMED_STATUSES = Object.keys(TIMED_STAGES) as S[];

/** Fecha desde la que se envía el recordatorio de descargos. */
export const defenseReminderOn = (defenseDeadline: string): string =>
  subtractBusinessDays(defenseDeadline, DEFENSE_REMINDER_BUSINESS_DAYS);
