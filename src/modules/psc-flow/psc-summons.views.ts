import type {
  CountedPrecedent,
  FineCalculation,
} from '../fine-assessment/rules/fine-calculator';
import type { RespondentWarning } from '../sanction-cases/case-respondents';
import type { RespondentCapacity } from '../sanction-cases/respondent-capacity';
import type { SanctionOutcome } from '../sanction-documents/sanction-class-values';
import type { TemplateVariable } from '../sanction-documents/template-variables';
import type { SanctionProcessStatus } from '../sanction-processes/entities/sanction-process.entity';

/** Variables de la citación que se muestran en la vista previa (paso 5.4). */
export const SUMMONS_PREVIEW_VARIABLES = [
  'occurredOn',
  'occurredTime',
  'occurredPlace',
  'reportSource',
  'offenderCapacity',
  'reason',
  'evidenceList',
  'conduct',
  'infringedRule',
  'appliedModifiers',
  'precedentsSummary',
  'sanctionDescription',
  'sanctionBasis',
] as const satisfies readonly TemplateVariable[];

export type SummonsPreviewVariable = (typeof SUMMONS_PREVIEW_VARIABLES)[number];

/**
 * Vista previa de la citación PSC con la tasación calculada hoy: la ve el
 * administrador («pendiente de fijación por el Consejo») y la confirma un
 * consejero. Nada de esto queda fijado hasta la confirmación.
 */
export interface PscSummonsPreview {
  processId: string;
  status: SanctionProcessStatus;
  /** Se puede confirmar: sin bloqueos ni conciliación pendiente. */
  ready: boolean;
  /** [MOTIVO BLOQUEO]: lo que la administración debe corregir. */
  blockers: string[];
  /** La clasificación exige la conciliación previa: no se cita sin ella. */
  conciliationRequired: boolean;
  respondents: {
    capacity: RespondentCapacity;
    warning: RespondentWarning | null;
    people: { name: string; hasEmail: boolean }[];
  };
  /** Copia informativa (propietarios y apoderados si los responsables son arrendatarios). */
  informed: { name: string }[];
  /** Tasación con los datos de hoy (desglose para la revisión del Consejo). */
  calculation: FineCalculation;
  defenseTermDays: number;
  /** [FECHA LIMITE DESCARGOS] si la citación se entrega hoy (`AAAA-MM-DD`). */
  expectedDefenseDeadline: string;
  /** Variables de la citación ya resueltas; `null` las que aún faltan. */
  summons: Record<SummonsPreviewVariable, string | null>;
}

/** Lo que una tasación aporta a los actos: sanción, fundamento y antecedentes contados. */
export interface CalculationFacts {
  outcome: SanctionOutcome | null;
  basis: string | null;
  precedents: CountedPrecedent[];
}

export function calculationFacts(
  calculation: FineCalculation,
): CalculationFacts {
  switch (calculation.kind) {
    case 'ASSESSED': {
      const { amount, equivalence, basis, precedents } = calculation.breakdown;
      return {
        outcome: { kind: 'PECUNIARY', amount, equivalence },
        basis,
        precedents,
      };
    }
    case 'NON_PECUNIARY':
      return {
        outcome: { kind: 'NON_PECUNIARY', measure: calculation.measure },
        basis: calculation.basis,
        precedents: calculation.precedents,
      };
    case 'BLOCKED':
      return { outcome: null, basis: null, precedents: [] };
  }
}
