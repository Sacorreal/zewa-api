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
  /** PSC: aviso al Consejo de que el expediente está listo para fijar el valor. */
  AssessmentReady = 'ASSESSMENT_READY',
  /** PSC: aviso al administrador de que no se pudo fijar el valor ni citar. */
  AssessmentBlocked = 'ASSESSMENT_BLOCKED',
  /** PSC: aviso al administrador de que la citación no llegó a un responsable. */
  SummonsDeliveryFailed = 'SUMMONS_DELIVERY_FAILED',
  /** PSC: aviso a la administración para registrar la aplicación de la medida. */
  MeasurePending = 'MEASURE_PENDING',
  /** PSC: comunicación al sancionado de las fechas de la medida. */
  MeasureApplication = 'MEASURE_APPLICATION',
  /** PSC: aviso al comité para programar la audiencia de conciliación. */
  ConciliationPending = 'CONCILIATION_PENDING',
  /** PSC: aviso a la administración y al Consejo de que no hay comité vigente. */
  ConciliationNoCommittee = 'CONCILIATION_NO_COMMITTEE',
  /** PSC: invitación a la audiencia de conciliación. */
  ConciliationInvitation = 'CONCILIATION_INVITATION',
  /** PSC: cancelación de la audiencia por renuncia del investigado. */
  ConciliationCancelled = 'CONCILIATION_CANCELLED',
  /** PSC: resultado de la conciliación (incluido el auto de cierre con acuerdo). */
  ConciliationOutcome = 'CONCILIATION_OUTCOME',
  /** PSC: venció el plazo de la conciliación sin resultado. */
  ConciliationExpired = 'CONCILIATION_EXPIRED',
}
