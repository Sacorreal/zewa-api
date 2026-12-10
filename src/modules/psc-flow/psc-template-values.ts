import type { ConciliationDecision } from '../fine-assessment/rules/fine-conciliation';
import {
  type FineRule,
  FineModifierKind,
} from '../fine-assessment/rules/fine-rule';
import { RespondentCapacity } from '../sanction-cases/case-respondents';
import {
  formatCitations,
  formatLongDate,
  joinNames,
} from '../sanction-documents/template-formatters';
import type { TemplateValues } from '../sanction-documents/template-variables';
import { formatCouncilAuthority } from '../sanction-settings/council-authority';
import type { PscIncident } from './entities/psc-incident.entity';
import { describeIncidentTime } from './incident-time';
import {
  describeReportSource,
  OFFENDER_CAPACITY_WORDING,
  PscEvidenceKind,
} from './psc-incident';

/** Tipo de cada prueba tal como lo nombra [RELACION PRUEBAS]. */
export const EVIDENCE_KIND_WORDING: Readonly<Record<PscEvidenceKind, string>> =
  {
    [PscEvidenceKind.Photo]: 'Registro fotográfico',
    [PscEvidenceKind.VideoAudio]: 'Video o audio',
    [PscEvidenceKind.SecurityLog]: 'Minuta de vigilancia',
    [PscEvidenceKind.WrittenComplaint]: 'Queja o testimonio escrito',
    [PscEvidenceKind.Other]: 'Otra prueba',
  };

export interface PscEvidenceItem {
  kind: PscEvidenceKind;
  description: string;
  fileName: string;
}

export interface PscRespondentNames {
  capacity: RespondentCapacity;
  names: readonly string[];
}

/** Antecedente en firme contado para la reincidencia, con su resolución si la tiene. */
export interface PscPrecedentItem {
  code: string;
  occurredOn: string;
  resolutionNumber: string | null;
  resolutionIssuedOn: string | null;
}

/** Datos del hecho que aparecen en los actos (nunca los de quien reporta). */
export type PscIncidentFacts = Pick<
  PscIncident,
  | 'occurredOn'
  | 'timeKind'
  | 'timeFrom'
  | 'timeTo'
  | 'place'
  | 'reportSource'
  | 'reportSourceOther'
  | 'offenderCapacity'
  | 'description'
  | 'councilAuthority'
>;

export interface PscOpeningInput {
  unitLocation: string;
  incident: PscIncidentFacts;
  evidence: readonly PscEvidenceItem[];
  respondents: PscRespondentNames;
  rule: FineRule;
  modifierKeys: readonly string[];
  precedents: readonly PscPrecedentItem[];
  previousProcessCode: string | null;
  conciliation: ConciliationDecision;
}

const fileFormat = (fileName: string): string => {
  const extension = fileName.split('.').pop();
  return extension && extension !== fileName ? extension.toUpperCase() : '';
};

/** [RELACION PRUEBAS]: «P1. Minuta de vigilancia: folio 23 (PDF)». */
export function describeEvidence(
  evidence: readonly PscEvidenceItem[],
  reportSource: string,
): string {
  if (!evidence.length) {
    return `No se aportaron pruebas documentales; el hecho se sustenta en el reporte de ${reportSource}.`;
  }
  return evidence
    .map(({ kind, description, fileName }, index) => {
      const format = fileFormat(fileName);
      return `P${index + 1}. ${EVIDENCE_KIND_WORDING[kind]}: ${description}${format ? ` (${format})` : ''}.`;
    })
    .join('\n');
}

/** [CALIDAD RESPONSABLE]: «arrendatario», «propietarios»... */
export function describeRespondentCapacity({
  capacity,
  names,
}: PscRespondentNames): string {
  const singular =
    capacity === RespondentCapacity.Lessee ? 'arrendatario' : 'propietario';
  return names.length > 1 ? `${singular}s` : singular;
}

/** [AGRAVANTES Y ATENUANTES] con su porcentaje. */
export function describeModifiers(
  rule: FineRule,
  modifierKeys: readonly string[],
): string {
  const applied = rule.modifiers.filter(({ key }) =>
    modifierKeys.includes(key),
  );
  if (!applied.length) {
    return 'No se aplicaron agravantes ni atenuantes.';
  }
  const items = applied.map(({ kind, label, percent }) =>
    kind === FineModifierKind.Aggravating
      ? `agravante «${label}» (+${percent} %)`
      : `atenuante «${label}» (−${percent} %)`,
  );
  return `Se tienen en cuenta las siguientes circunstancias: ${joinNames(items)}.`;
}

/** [ANTECEDENTES]: antecedentes en firme contados y, si aplica, la multa sucesiva. */
export function describePrecedents(
  precedents: readonly PscPrecedentItem[],
  previousProcessCode: string | null,
): string {
  const counted = precedents.map(
    ({ code, occurredOn, resolutionNumber, resolutionIssuedOn }) =>
      resolutionNumber && resolutionIssuedOn
        ? `${code}, Resolución ${resolutionNumber} del ${formatLongDate(resolutionIssuedOn)}`
        : `${code} (hecho del ${formatLongDate(occurredOn)})`,
  );
  const summary = counted.length
    ? `Se registran los siguientes antecedentes en firme dentro de la ventana de reincidencia: ${counted.join('; ')}.`
    : 'No se registran antecedentes en firme que se tengan en cuenta para la reincidencia.';
  return previousProcessCode
    ? `${summary} Este expediente corresponde a la persistencia del incumplimiento sancionado en el expediente ${previousProcessCode}.`
    : summary;
}

/** [NORMA INFRINGIDA]: citas de la regla o, sin ellas, su fundamento en texto. */
export const describeInfringedRule = (rule: FineRule): string | null =>
  rule.citations.length ? formatCitations(rule.citations) : rule.basis;

/** [SIGUIENTE ACTUACION] según la decisión de conciliación. */
export function describeNextStep(conciliation: ConciliationDecision): string {
  if (!conciliation.required) {
    return 'ORDENAR la citación a descargos, para que el investigado ejerza su derecho a la defensa y contradicción.';
  }
  return `REMITIR el caso al Comité de Convivencia para la conciliación previa exigida por ${formatCitations(conciliation.citations)}, antes de la citación a descargos.`;
}

/** Variables del hecho que comparten los actos PSC. */
export function pscIncidentValues(
  incident: PscIncidentFacts,
  evidence: readonly PscEvidenceItem[],
): TemplateValues {
  const reportSource = describeReportSource(
    incident.reportSource,
    incident.reportSourceOther,
  );
  return {
    councilAuthorityBasis: formatCouncilAuthority(incident.councilAuthority),
    occurredOn: formatLongDate(incident.occurredOn),
    occurredTime: describeIncidentTime({
      kind: incident.timeKind,
      from: incident.timeFrom,
      to: incident.timeTo,
    }),
    occurredPlace: incident.place,
    reportSource,
    offenderCapacity: OFFENDER_CAPACITY_WORDING[incident.offenderCapacity],
    reason: incident.description,
    evidenceList: describeEvidence(evidence, reportSource),
  };
}

/**
 * Variables del AUTO DE APERTURA PSC: el hecho, los responsables y la
 * calificación provisional (conducta, norma, modificadores y antecedentes,
 * sin valor en pesos) con la siguiente actuación.
 */
export function pscOpeningValues(input: PscOpeningInput): TemplateValues {
  return {
    ...pscIncidentValues(input.incident, input.evidence),
    unitLocation: input.unitLocation,
    respondentNames: joinNames(input.respondents.names),
    respondentCapacity: describeRespondentCapacity(input.respondents),
    conduct: input.rule.conduct?.name ?? input.rule.key,
    infringedRule: describeInfringedRule(input.rule),
    appliedModifiers: describeModifiers(input.rule, input.modifierKeys),
    precedentsSummary: describePrecedents(
      input.precedents,
      input.previousProcessCode,
    ),
    nextStep: describeNextStep(input.conciliation),
  };
}
