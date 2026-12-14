import type { SanctionProcessStatus } from '../../sanction-processes/entities/sanction-process.entity';
import type { ConciliationOutcome, WaiverChannel } from './conciliation-rules';

/** Etapa de conciliación de un expediente PSC en su ficha. */
export interface PscConciliationView {
  enteredOn: string;
  termDays: number;
  /** [FECHA LIMITE CONCILIACION]. */
  deadline: string;
  /** Días hábiles que faltan para la fecha límite (0 si ya llegó). */
  businessDaysLeft: number;
  /** [FUNDAMENTO CONCILIACION] redactado. */
  basis: string;
  /** [PARTES CONCILIACION] con los responsables de hoy. */
  parties: string;
  hearing: { date: string; time: string; place: string } | null;
  scheduleCount: number;
  /** Se puede programar o reprogramar (sin resultado y con cupo). */
  canSchedule: boolean;
  outcome: ConciliationOutcome | null;
  outcomeLabel: string | null;
  outcomeOn: string | null;
  waiver: {
    channel: WaiverChannel;
    byName: string | null;
    reason: string | null;
  } | null;
  commitments: string[];
  record: { id: string; fileName: string; url: string } | null;
  recordedByName: string | null;
  /** Miembros vigentes del comité (vacío: nadie puede programar la audiencia). */
  committee: { name: string }[];
}

/** Fila de la bandeja de conciliaciones del comité. */
export interface PscConciliationSummaryView {
  processId: string;
  code: string;
  status: SanctionProcessStatus;
  unitLocation: string;
  enteredOn: string;
  deadline: string;
  hearing: { date: string; time: string; place: string } | null;
  outcome: ConciliationOutcome | null;
}

/** Lo que la página pública de renuncia muestra al responsable. */
export interface ConciliationWaiverView {
  tenantName: string;
  tenantLogoUrl: string | null;
  processCode: string;
  unitLocation: string;
  recipientName: string;
  hearing: { date: string; time: string; place: string } | null;
  deadline: string;
  /** `false` si la etapa ya terminó: la renuncia no procede. */
  open: boolean;
}
