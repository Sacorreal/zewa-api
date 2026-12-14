import type {
  CouncilSessionKindValue,
  CouncilSessionModalityValue,
} from '../../../events/contracts/app-event-map';

const SESSION_KIND_LABELS: Record<CouncilSessionKindValue, string> = {
  ORDINARY: 'ordinaria',
  EXTRAORDINARY: 'extraordinaria',
};

const MODALITY_LABELS: Record<CouncilSessionModalityValue, string> = {
  IN_PERSON: 'Presencial',
  VIRTUAL: 'Virtual',
};

/** «sesión ordinaria del Consejo», en minúscula para usar dentro de una frase. */
export const describeSessionKind = (kind: CouncilSessionKindValue): string =>
  `sesión ${SESSION_KIND_LABELS[kind]} del Consejo`;

/** «Sesión ordinaria del Consejo de Conjunto Los Pinos» (resumen del evento de calendario). */
export const sessionTitle = (
  kind: CouncilSessionKindValue,
  tenantName: string,
): string => `Sesión ${SESSION_KIND_LABELS[kind]} del Consejo de ${tenantName}`;

export const describeModality = (modality: CouncilSessionModalityValue) =>
  MODALITY_LABELS[modality];
