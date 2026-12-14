import { SanctionProcessStatus as S } from './entities/sanction-process.entity';

/**
 * Nombre de cada estado en los correos ([ESTADO EXPEDIENTE]). Espejo de
 * `SANCTION_STATUS_LABELS` del frontend.
 */
export const SANCTION_STATUS_LABELS: Readonly<Record<S, string>> = {
  [S.Open]: 'En trámite',
  [S.Closed]: 'Cerrado',
  [S.Registered]: 'Registro',
  [S.Classified]: 'Clasificado',
  [S.InConciliation]: 'En conciliación',
  [S.Conciliated]: 'Conciliado',
  [S.Voided]: 'Anulado',
  [S.PendingNotification]: 'Pendiente de notificación',
  [S.AwaitingDefense]: 'En término de descargos',
  [S.DefenseReview]: 'Descargos en revisión',
  [S.AwaitingResolution]: 'Pendiente de resolución',
  [S.ResolutionNotification]: 'Resolución por notificar',
  [S.AppealWindow]: 'En término de reposición',
  [S.AppealReview]: 'Reposición en revisión',
  [S.JudicialWindow]: 'En término de impugnación',
  [S.JudicialInquiry]: 'Verificación judicial',
  [S.JudicialSuspended]: 'Suspendido por impugnación',
  [S.Firm]: 'En firme',
  [S.ChargeOrdered]: 'Orden de cargue',
  [S.Charged]: 'Cargada en contabilidad',
  [S.PendingPayment]: 'Pendiente de pago',
  [S.Paid]: 'Pagada',
  [S.MeasureInProgress]: 'Medida en aplicación',
  [S.MeasureFulfilled]: 'Cerrado por cumplimiento',
  [S.Revoked]: 'Revocada',
  [S.ExpiredTerms]: 'Cerrado por vencimiento de términos',
};
