/** Tipo de correo del expediente (columna `message` de las notificaciones). */
export enum SanctionMessageKind {
  /** Citación a descargos al propietario o apoderado. */
  Summons = 'SUMMONS',
  /** Resolución (sanción o no sanción). */
  Resolution = 'RESOLUTION',
  /** Decisión del recurso de reposición. */
  AppealDecision = 'APPEAL_DECISION',
  /** Auto de cierre. */
  Closure = 'CLOSURE',
  /** Orden de cargue contable. */
  AccountingOrder = 'ACCOUNTING_ORDER',
  /** Aviso interno de apertura del proceso. */
  CaseOpened = 'CASE_OPENED',
  /** Aviso interno: llegaron descargos o un recurso. */
  SubmissionReceived = 'SUBMISSION_RECEIVED',
  /** Constancia de recepción al remitente. */
  SubmissionReceipt = 'SUBMISSION_RECEIPT',
  /** Recordatorio al propietario antes del vencimiento de descargos. */
  DefenseReminder = 'DEFENSE_REMINDER',
  /** Alerta interna de un plazo (Consejo o impugnación judicial). */
  DeadlineAlert = 'DEADLINE_ALERT',
  /** Aviso interno de un cambio de estado relevante. */
  StatusNotice = 'STATUS_NOTICE',
  /** PSC: aviso al Consejo de que la clasificación del agente está lista. */
  ClassificationReady = 'CLASSIFICATION_READY',
  /** PSC: aviso de clasificación confirmada con el auto de apertura. */
  ClassificationConfirmed = 'CLASSIFICATION_CONFIRMED',
  /** PSC: aviso de proceso descartado por el Consejo. */
  CaseDiscarded = 'CASE_DISCARDED',
}
