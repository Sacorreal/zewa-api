import { ConflictException } from '@nestjs/common';
import { SanctionProcessStatus as S } from './entities/sanction-process.entity';

/** Quién dispara una acción: el sistema o una persona con su rol. */
export enum TransitionActor {
  System = 'SYSTEM',
  Council = 'COUNCIL',
  Administrator = 'ADMINISTRATOR',
  Accountant = 'ACCOUNTANT',
  /** Miembro del comité de convivencia (conciliación PSC). */
  Committee = 'COMMITTEE',
  /** Propietario o apoderado, por los formularios públicos. */
  Public = 'PUBLIC',
}

/** Acciones que cambian el estado de un expediente (comunes a IPA y PSC). */
export enum SanctionProcessAction {
  SummonsNotified = 'SUMMONS_NOTIFIED',
  DefenseSubmitted = 'DEFENSE_SUBMITTED',
  /** La administración registra los descargos radicados en físico (CA-19). */
  DefenseFiledPhysically = 'DEFENSE_FILED_PHYSICALLY',
  DefenseTermEnded = 'DEFENSE_TERM_ENDED',
  SanctionImposed = 'SANCTION_IMPOSED',
  SanctionNotImposed = 'SANCTION_NOT_IMPOSED',
  NoDefenseResolved = 'NO_DEFENSE_RESOLVED',
  CouncilTermExpired = 'COUNCIL_TERM_EXPIRED',
  ResolutionNotified = 'RESOLUTION_NOTIFIED',
  AppealSubmitted = 'APPEAL_SUBMITTED',
  /** La administración registra el recurso radicado en físico (CA-19). */
  AppealFiledPhysically = 'APPEAL_FILED_PHYSICALLY',
  AppealTermEnded = 'APPEAL_TERM_ENDED',
  AppealDismissed = 'APPEAL_DISMISSED',
  AppealGranted = 'APPEAL_GRANTED',
  JudicialTermEnded = 'JUDICIAL_TERM_ENDED',
  JudicialFiled = 'JUDICIAL_FILED',
  JudicialNotFiled = 'JUDICIAL_NOT_FILED',
  RulingConfirms = 'RULING_CONFIRMS',
  RulingAnnuls = 'RULING_ANNULS',
  ChargeDateReached = 'CHARGE_DATE_REACHED',
  AccountingCharged = 'ACCOUNTING_CHARGED',
  PaymentPending = 'PAYMENT_PENDING',
  PaymentReceived = 'PAYMENT_RECEIVED',
  /** PSC: el administrador anula el expediente en registro, con motivo. */
  CaseVoided = 'CASE_VOIDED',
  /** PSC: un consejero confirma la conducta del hecho (paso 5.3). */
  ClassificationConfirmed = 'CLASSIFICATION_CONFIRMED',
  /** PSC: un consejero descarta el proceso porque el hecho no es sancionable. */
  CaseDiscarded = 'CASE_DISCARDED',
  /** PSC: un consejero fija el valor y envía la citación a descargos (paso 5.4). */
  SummonsIssued = 'SUMMONS_ISSUED',
  /** PSC: la administración registra las fechas de una medida con duración (paso 5.7). */
  MeasureApplicationRecorded = 'MEASURE_APPLICATION_RECORDED',
  /** PSC: la medida se cumplió (inmediata al quedar en firme, o al terminar su duración). */
  MeasureFulfilled = 'MEASURE_FULFILLED',
  /** PSC: la conducta confirmada exige la conciliación previa (automático, paso 5.3.1). */
  ConciliationStarted = 'CONCILIATION_STARTED',
  /** PSC: acuerdo en la audiencia; el expediente se cierra sin sanción. */
  ConciliationAgreed = 'CONCILIATION_AGREED',
  /** PSC: el comité registra que no hubo acuerdo, que el investigado no asistió o su renuncia escrita. */
  ConciliationEnded = 'CONCILIATION_ENDED',
  /** PSC: un responsable renuncia a la conciliación por el formulario público. */
  ConciliationWaived = 'CONCILIATION_WAIVED',
  /** PSC: venció el plazo de la etapa sin resultado registrado. */
  ConciliationTermExpired = 'CONCILIATION_TERM_EXPIRED',
  /** Solo el SUPERADMIN en desarrollo: cualquier estado. */
  DevelopmentOverride = 'DEVELOPMENT_OVERRIDE',
}

type A = SanctionProcessAction;
const A = SanctionProcessAction;

interface TransitionRule {
  from: readonly S[];
  to: S;
  actor: TransitionActor;
}

/** Única fuente de qué acción se permite en cada estado y a dónde lleva. */
export const SANCTION_TRANSITIONS: Readonly<
  Record<Exclude<A, typeof A.DevelopmentOverride>, TransitionRule>
> = {
  [A.SummonsNotified]: {
    from: [S.PendingNotification],
    to: S.AwaitingDefense,
    actor: TransitionActor.System,
  },
  [A.DefenseSubmitted]: {
    from: [S.AwaitingDefense],
    to: S.DefenseReview,
    actor: TransitionActor.Public,
  },
  /**
   * El escrito pudo radicarse el último día del plazo y registrarse cuando el
   * temporizador ya avanzó: se admite mientras el Consejo no haya decidido.
   */
  [A.DefenseFiledPhysically]: {
    from: [S.AwaitingDefense, S.AwaitingResolution],
    to: S.DefenseReview,
    actor: TransitionActor.Administrator,
  },
  [A.DefenseTermEnded]: {
    from: [S.AwaitingDefense],
    to: S.AwaitingResolution,
    actor: TransitionActor.System,
  },
  [A.SanctionImposed]: {
    from: [S.DefenseReview],
    to: S.ResolutionNotification,
    actor: TransitionActor.Council,
  },
  /** Sin descargos, solo si el flujo lo admite (PSC: falta de mérito). */
  [A.SanctionNotImposed]: {
    from: [S.DefenseReview, S.AwaitingResolution],
    to: S.Revoked,
    actor: TransitionActor.Council,
  },
  [A.NoDefenseResolved]: {
    from: [S.AwaitingResolution],
    to: S.ResolutionNotification,
    actor: TransitionActor.Council,
  },
  [A.CouncilTermExpired]: {
    from: [S.DefenseReview, S.AwaitingResolution, S.AppealReview],
    to: S.ExpiredTerms,
    actor: TransitionActor.System,
  },
  [A.ResolutionNotified]: {
    from: [S.ResolutionNotification],
    to: S.AppealWindow,
    actor: TransitionActor.System,
  },
  [A.AppealSubmitted]: {
    from: [S.AppealWindow],
    to: S.AppealReview,
    actor: TransitionActor.Public,
  },
  [A.AppealFiledPhysically]: {
    from: [S.AppealWindow, S.JudicialWindow],
    to: S.AppealReview,
    actor: TransitionActor.Administrator,
  },
  [A.AppealTermEnded]: {
    from: [S.AppealWindow],
    to: S.JudicialWindow,
    actor: TransitionActor.System,
  },
  [A.AppealDismissed]: {
    from: [S.AppealReview],
    to: S.JudicialWindow,
    actor: TransitionActor.Council,
  },
  [A.AppealGranted]: {
    from: [S.AppealReview],
    to: S.Revoked,
    actor: TransitionActor.Council,
  },
  [A.JudicialTermEnded]: {
    from: [S.JudicialWindow],
    to: S.JudicialInquiry,
    actor: TransitionActor.System,
  },
  [A.JudicialFiled]: {
    from: [S.JudicialInquiry],
    to: S.JudicialSuspended,
    actor: TransitionActor.Council,
  },
  [A.JudicialNotFiled]: {
    from: [S.JudicialInquiry],
    to: S.Firm,
    actor: TransitionActor.Council,
  },
  [A.RulingConfirms]: {
    from: [S.JudicialSuspended],
    to: S.Firm,
    actor: TransitionActor.Council,
  },
  [A.RulingAnnuls]: {
    from: [S.JudicialSuspended],
    to: S.Revoked,
    actor: TransitionActor.Council,
  },
  [A.ChargeDateReached]: {
    from: [S.Firm],
    to: S.ChargeOrdered,
    actor: TransitionActor.System,
  },
  [A.AccountingCharged]: {
    from: [S.ChargeOrdered],
    to: S.Charged,
    actor: TransitionActor.Administrator,
  },
  [A.PaymentPending]: {
    from: [S.Charged],
    to: S.PendingPayment,
    actor: TransitionActor.Accountant,
  },
  [A.PaymentReceived]: {
    from: [S.PendingPayment],
    to: S.Paid,
    actor: TransitionActor.Accountant,
  },
  [A.CaseVoided]: {
    from: [S.Registered],
    to: S.Voided,
    actor: TransitionActor.Administrator,
  },
  [A.ClassificationConfirmed]: {
    from: [S.Registered],
    to: S.Classified,
    actor: TransitionActor.Council,
  },
  [A.CaseDiscarded]: {
    from: [S.Registered],
    to: S.Voided,
    actor: TransitionActor.Council,
  },
  [A.SummonsIssued]: {
    from: [S.Classified],
    to: S.PendingNotification,
    actor: TransitionActor.Council,
  },
  [A.MeasureApplicationRecorded]: {
    from: [S.Firm],
    to: S.MeasureInProgress,
    actor: TransitionActor.Administrator,
  },
  [A.MeasureFulfilled]: {
    from: [S.Firm, S.MeasureInProgress],
    to: S.MeasureFulfilled,
    actor: TransitionActor.System,
  },
  [A.ConciliationStarted]: {
    from: [S.Classified],
    to: S.InConciliation,
    actor: TransitionActor.System,
  },
  [A.ConciliationAgreed]: {
    from: [S.InConciliation],
    to: S.Conciliated,
    actor: TransitionActor.Committee,
  },
  [A.ConciliationEnded]: {
    from: [S.InConciliation],
    to: S.Classified,
    actor: TransitionActor.Committee,
  },
  [A.ConciliationWaived]: {
    from: [S.InConciliation],
    to: S.Classified,
    actor: TransitionActor.Public,
  },
  [A.ConciliationTermExpired]: {
    from: [S.InConciliation],
    to: S.Classified,
    actor: TransitionActor.System,
  },
};

export type FlowAction = keyof typeof SANCTION_TRANSITIONS;

/** Estados terminales: el expediente ya no cambia. */
export const TERMINAL_STATUSES: readonly S[] = [
  S.Paid,
  S.Revoked,
  S.ExpiredTerms,
  S.Closed,
  S.Voided,
  S.MeasureFulfilled,
  S.Conciliated,
];

/**
 * Sanción en firme, pecuniaria o no (incluida la amonestación): cuenta como
 * antecedente para la reincidencia. No cuentan las revocadas, anuladas,
 * conciliadas, vencidas, suspendidas por impugnación judicial ni las que siguen en trámite.
 */
export const FIRM_STATUSES: readonly S[] = [
  S.Firm,
  S.ChargeOrdered,
  S.Charged,
  S.PendingPayment,
  S.Paid,
  S.MeasureInProgress,
  S.MeasureFulfilled,
];

export const canApply = (action: FlowAction, status: S): boolean =>
  SANCTION_TRANSITIONS[action].from.includes(status);

/** Estado de destino; 409 si la acción no se permite en el estado actual. */
export function assertTransition(action: FlowAction, status: S): S {
  if (!canApply(action, status)) {
    throw new ConflictException(
      'Esta acción no está permitida en el estado actual del expediente.',
    );
  }
  return SANCTION_TRANSITIONS[action].to;
}

/** Acciones de personas disponibles en un estado (para la UI y el cambio masivo). */
export const availableActions = (status: S): FlowAction[] =>
  (Object.keys(SANCTION_TRANSITIONS) as FlowAction[]).filter(
    (action) =>
      SANCTION_TRANSITIONS[action].actor !== TransitionActor.System &&
      SANCTION_TRANSITIONS[action].actor !== TransitionActor.Public &&
      canApply(action, status),
  );
