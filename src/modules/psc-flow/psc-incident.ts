import { type IncidentTime, incidentTimeError } from './incident-time';

/** Calidad de quien reporta el hecho ([FUENTE REPORTE]). */
export enum ReportSource {
  Security = 'SECURITY',
  Administration = 'ADMINISTRATION',
  Resident = 'RESIDENT',
  Other = 'OTHER',
}

/** Calidad de la persona a quien se atribuye el hecho ([CALIDAD INFRACTOR]). */
export enum OffenderCapacity {
  Owner = 'OWNER',
  Lessee = 'LESSEE',
  Resident = 'RESIDENT',
  Visitor = 'VISITOR',
  Worker = 'WORKER',
  Unidentified = 'UNIDENTIFIED',
}

/** Tipo de una prueba del registro del hecho. */
export enum PscEvidenceKind {
  Photo = 'PHOTO',
  VideoAudio = 'VIDEO_AUDIO',
  SecurityLog = 'SECURITY_LOG',
  WrittenComplaint = 'WRITTEN_COMPLAINT',
  Other = 'OTHER',
}

export const PSC_INCIDENT_LIMITS = {
  description: 2000,
  place: 200,
  reportSourceOther: 120,
  reporterName: 160,
  reporterContact: 160,
  affectedPartyName: 160,
  affectedPartyEmail: 254,
  evidenceDescription: 200,
  voidReason: 1000,
} as const;

/** Redacción de [FUENTE REPORTE]: la calidad, nunca el nombre. */
export function describeReportSource(
  source: ReportSource,
  other: string | null,
): string {
  switch (source) {
    case ReportSource.Security:
      return 'el personal de vigilancia';
    case ReportSource.Administration:
      return 'la Administración';
    case ReportSource.Resident:
      return 'un residente del conjunto';
    case ReportSource.Other:
      return other ?? 'otra fuente';
  }
}

/** Redacción de [CALIDAD INFRACTOR]. */
export const OFFENDER_CAPACITY_WORDING: Readonly<
  Record<OffenderCapacity, string>
> = {
  [OffenderCapacity.Owner]: 'el propietario',
  [OffenderCapacity.Lessee]: 'el arrendatario',
  [OffenderCapacity.Resident]: 'un residente',
  [OffenderCapacity.Visitor]: 'un visitante',
  [OffenderCapacity.Worker]: 'un trabajador o contratista',
  [OffenderCapacity.Unidentified]: 'una persona no identificada',
};

/** Lo que el formulario del hecho declara (la unidad y las pruebas van aparte). */
export interface PscIncidentInput {
  occurredOn: string;
  time: IncidentTime;
  reportSource: ReportSource;
  reportSourceOther: string | null;
  affectedPartyMembershipId: string | null;
  affectedPartyName: string | null;
  affectedPartyEmail: string | null;
}

/**
 * Primer problema de coherencia del hecho, o `null`. `today` es la fecha de
 * Colombia (`AAAA-MM-DD`): el hecho no puede ser futuro.
 */
export function pscIncidentError(
  input: PscIncidentInput,
  today: string,
): string | null {
  if (input.occurredOn > today) {
    return 'La fecha del hecho no puede ser futura.';
  }
  const timeError = incidentTimeError(input.time);
  if (timeError) return timeError;
  if (input.reportSource === ReportSource.Other && !input.reportSourceOther) {
    return 'Indica quién reportó el hecho.';
  }
  const manual = Boolean(input.affectedPartyName || input.affectedPartyEmail);
  if (input.affectedPartyMembershipId && manual) {
    return 'Elige la parte afectada del censo o escríbela, no ambas.';
  }
  if (manual && !(input.affectedPartyName && input.affectedPartyEmail)) {
    return 'Escribe el nombre y el correo de la parte afectada.';
  }
  return null;
}
