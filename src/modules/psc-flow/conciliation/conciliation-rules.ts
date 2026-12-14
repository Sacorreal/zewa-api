import { addBusinessDays } from '../../../utils/business-days';
import { CLOCK_TIME_PATTERN } from '../incident-time';

/** Resultado de la etapa de conciliación previa (paso 5.3.1). */
export enum ConciliationOutcome {
  /** Acuerdo con compromisos: el expediente queda CONCILIADO. */
  Agreement = 'AGREEMENT',
  NoAgreement = 'NO_AGREEMENT',
  /** Inasistencia del investigado. */
  NoShow = 'NO_SHOW',
  /** Renuncia escrita del investigado (formulario o escrito). */
  Waived = 'WAIVED',
  /** Venció la fecha límite sin resultado registrado (sistema). */
  Expired = 'EXPIRED',
}

/** Resultados que registra el comité (los demás los fija el sistema o el formulario). */
export const COMMITTEE_OUTCOMES = [
  ConciliationOutcome.Agreement,
  ConciliationOutcome.NoAgreement,
  ConciliationOutcome.NoShow,
  ConciliationOutcome.Waived,
] as const;
export type CommitteeOutcome = (typeof COMMITTEE_OUTCOMES)[number];

/** Por dónde llegó la renuncia del investigado. */
export enum WaiverChannel {
  /** Formulario público con el enlace de un solo uso. */
  Online = 'ONLINE',
  /** Escrito entregado al comité, que lo registra con su soporte. */
  Written = 'WRITTEN',
}

/** [RESULTADO CONCILIACION]. */
export const CONCILIATION_OUTCOME_LABELS: Readonly<
  Record<ConciliationOutcome, string>
> = {
  [ConciliationOutcome.Agreement]: 'acuerdo',
  [ConciliationOutcome.NoAgreement]: 'sin acuerdo',
  [ConciliationOutcome.NoShow]: 'inasistencia del investigado',
  [ConciliationOutcome.Waived]: 'renuncia del investigado',
  [ConciliationOutcome.Expired]: 'plazo vencido sin resultado',
};

export const CONCILIATION_LIMITS = {
  place: 300,
  commitment: 1000,
  commitments: 20,
  waiverReason: 2000,
  /** Programación inicial más una reprogramación. */
  schedulings: 2,
} as const;

/** [FECHA LIMITE CONCILIACION]: entrada en la etapa + [DIAS CONCILIACION COMITE] hábiles. */
export const conciliationDeadlineOf = (
  enteredOn: string,
  termDays: number,
): string => addBusinessDays(enteredOn, termDays);

/** La etapa vence el día siguiente a la fecha límite sin resultado. */
export const isConciliationDue = (deadline: string, today: string): boolean =>
  today > deadline;

export interface HearingInput {
  date: string;
  time: string;
  place: string;
}

/** Mensaje del primer problema de la programación, o `null` si es válida. */
export function hearingError(
  { date, time, place }: HearingInput,
  context: { today: string; deadline: string; schedulings: number },
): string | null {
  if (context.schedulings >= CONCILIATION_LIMITS.schedulings) {
    return 'La audiencia ya se reprogramó una vez: no admite otra reprogramación.';
  }
  if (!CLOCK_TIME_PATTERN.test(time)) {
    return 'Indica la hora de la audiencia (HH:MM).';
  }
  if (!place.trim()) return 'Indica el lugar o el enlace de la reunión.';
  if (place.trim().length > CONCILIATION_LIMITS.place) {
    return `El lugar admite hasta ${CONCILIATION_LIMITS.place} caracteres.`;
  }
  if (date < context.today) {
    return 'La fecha de la audiencia no puede ser anterior a hoy.';
  }
  if (date >= context.deadline) {
    return 'La audiencia debe ser anterior a la fecha límite de la conciliación.';
  }
  return null;
}

export interface OutcomeInput {
  outcome: CommitteeOutcome;
  /** Acta de la audiencia o escrito de renuncia, ya confirmado. */
  recordAttachmentId: string | null;
  commitments: readonly string[];
}

/**
 * Mensaje del primer problema del resultado, o `null` si es válido. El
 * acuerdo, la falta de acuerdo y la inasistencia exigen el acta; la renuncia
 * escrita, el escrito. Solo el acuerdo lleva compromisos, y una audiencia
 * solo pudo celebrarse si estaba programada.
 */
export function outcomeError(
  { outcome, recordAttachmentId, commitments }: OutcomeInput,
  hearingScheduled: boolean,
): string | null {
  if (!recordAttachmentId) {
    return outcome === ConciliationOutcome.Waived
      ? 'Adjunta el escrito de renuncia del investigado.'
      : 'Adjunta el acta o constancia de la audiencia.';
  }
  const items = commitments.map((item) => item.trim()).filter(Boolean);
  if (outcome === ConciliationOutcome.Agreement) {
    if (!items.length) return 'Registra los compromisos del acuerdo.';
    if (items.length > CONCILIATION_LIMITS.commitments) {
      return `El acuerdo admite hasta ${CONCILIATION_LIMITS.commitments} compromisos.`;
    }
    if (items.some((item) => item.length > CONCILIATION_LIMITS.commitment)) {
      return `Cada compromiso admite hasta ${CONCILIATION_LIMITS.commitment} caracteres.`;
    }
  } else if (items.length) {
    return 'Solo un acuerdo lleva compromisos.';
  }
  if (outcome !== ConciliationOutcome.Waived && !hearingScheduled) {
    return 'Programa la audiencia antes de registrar su resultado.';
  }
  return null;
}

/** [COMPROMISOS CONCILIACION]: lista numerada. */
export const numberedCommitments = (commitments: readonly string[]): string =>
  commitments.map((item, index) => `${index + 1}. ${item}`).join('\n');

export interface ConciliationPartiesInput {
  respondents: string;
  respondentCapacity: string;
  unitLocation: string;
  tenantName: string;
  affectedPartyName: string | null;
}

/**
 * [PARTES CONCILIACION]: el investigado y la contraparte, que es la parte
 * afectada si se registró o, si no, la comunidad del conjunto representada por
 * el Comité de Convivencia (CA-21).
 */
export function conciliationPartiesOf(input: ConciliationPartiesInput): string {
  const investigated = `${input.respondents} (${input.respondentCapacity} de la unidad ${input.unitLocation})`;
  const counterpart = input.affectedPartyName
    ? `${input.affectedPartyName}, parte afectada`
    : `la comunidad del ${input.tenantName}, representada por el Comité de Convivencia`;
  return `${investigated} y ${counterpart}`;
}
