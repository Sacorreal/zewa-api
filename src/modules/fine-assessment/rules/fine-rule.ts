import type { VerifiedCitation } from '../../ai-context/agent-kit/labeled-sources';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';

export enum FineSanctionKind {
  /** Al menos un escalón de la escala es una multa en dinero. */
  Pecuniary = 'PECUNIARY',
  /** Todos los escalones son medidas (amonestación, restricción de uso...): no se tasa en dinero. */
  NonPecuniary = 'NON_PECUNIARY',
}

/** Cómo se cumple una medida no pecuniaria (Ley 675 de 2001, art. 59). */
export enum MeasureExecution {
  /** Se aplica entre una fecha de inicio y una de fin (p. ej. restricción de uso). */
  WithDuration = 'WITH_DURATION',
  /** Se cumple con la firmeza de la resolución (p. ej. amonestación escrita). */
  Immediate = 'IMMEDIATE',
}

export interface NonPecuniaryMeasure {
  description: string;
  execution: MeasureExecution;
}

export enum FineBase {
  /** Cuota mensual de expensa común de la unidad. */
  MonthlyFee = 'MONTHLY_FEE',
  FixedAmount = 'FIXED_AMOUNT',
  /** Salario mínimo mensual legal vigente del año de la imposición, que registra ZEWA. */
  MinimumWage = 'MINIMUM_WAGE',
}

export enum FineUnit {
  /** Número de cuotas de la expensa común. */
  Installments = 'INSTALLMENTS',
  /** Porcentaje de la cuota de la expensa común. */
  Percent = 'PERCENT',
  Pesos = 'PESOS',
  /** Número de salarios mínimos mensuales legales vigentes (SMMLV). */
  MinimumWages = 'MINIMUM_WAGES',
}

export enum RecidivismSubject {
  Unit = 'UNIT',
  Owner = 'OWNER',
  /** Solo PSC: la persona responsable del proceso, aunque el antecedente sea de otra unidad. */
  Respondent = 'RESPONDENT',
}

/** Qué sanción anterior cuenta como antecedente. */
export enum RecidivismScope {
  /** Misma conducta del catálogo (en IPA, cualquier IPA). */
  SameConduct = 'SAME_CONDUCT',
  /** Mismo tipo de proceso, cualquier conducta. */
  SameProcessType = 'SAME_PROCESS_TYPE',
  /** Cualquier sanción en firme. */
  AnySanction = 'ANY_SANCTION',
}

export enum FineModifierKind {
  Aggravating = 'AGGRAVATING',
  Mitigating = 'MITIGATING',
}

export enum RoundingMode {
  Nearest = 'NEAREST',
  Up = 'UP',
  Down = 'DOWN',
}

export const ROUNDING_MULTIPLES = [1, 100, 1000] as const;
export type RoundingMultiple = (typeof ROUNDING_MULTIPLES)[number];

export enum FineRuleOrigin {
  /** Propuesta por el agente, con cita a los documentos del conjunto. */
  Agent = 'AGENT',
  /** Definida o asumida por el administrador. */
  Administrator = 'ADMINISTRATOR',
}

export const FINE_PROCESS_TYPES = Object.values(SanctionProcessType);

/** Escalón en dinero: aplica desde la ocurrencia `fromOccurrence` (1 = primera vez). */
export interface MonetaryStep {
  fromOccurrence: number;
  value: number;
  unit: FineUnit;
}

/** Escalón no pecuniario (solo PSC): p. ej. amonestación escrita en la primera ocurrencia. */
export interface MeasureStep {
  fromOccurrence: number;
  measure: NonPecuniaryMeasure;
}

export type FineStep = MonetaryStep | MeasureStep;

export const isMeasureStep = (step: FineStep): step is MeasureStep =>
  'measure' in step && step.measure != null;

export interface FineRecidivism {
  /** Periodo, hacia atrás desde la fecha del hecho, en que una sanción cuenta como antecedente. */
  windowMonths: number;
  subject: RecidivismSubject;
  scope: RecidivismScope;
}

export interface FineModifier {
  key: string;
  label: string;
  kind: FineModifierKind;
  /** Magnitud positiva; el tipo dice si suma o resta. */
  percent: number;
  citations: VerifiedCitation[];
}

export interface FineAmountLimit {
  value: number;
  unit: FineUnit;
}

export interface FineRounding {
  mode: RoundingMode;
  multiple: RoundingMultiple;
}

export enum ConciliationRequirement {
  Required = 'REQUIRED',
  NotRequired = 'NOT_REQUIRED',
}

/** Condiciones de lista cerrada, evaluables sin LLM con los datos del expediente. */
export interface ConciliationConditions {
  /** Solo si el expediente tiene parte afectada registrada. */
  onlyWithAffectedParty: boolean;
  /** Solo hasta esta ocurrencia (1 = solo la primera vez); `null` = todas. */
  upToOccurrence: number | null;
}

/** Solo PSC: si el reglamento exige conciliar ante el comité antes de sancionar la conducta. */
export interface FineConciliation {
  requirement: ConciliationRequirement;
  conditions: ConciliationConditions;
  citations: VerifiedCitation[];
}

export const NO_CONCILIATION_CONDITIONS: ConciliationConditions = {
  onlyWithAffectedParty: false,
  upToOccurrence: null,
};

export interface FineConduct {
  name: string;
  description: string;
}

/** Regla de una tabla de tasación confirmada: completa y lista para calcular. */
export interface FineRule {
  key: string;
  processType: SanctionProcessType;
  /** Solo PSC. */
  conduct: FineConduct | null;
  sanctionKind: FineSanctionKind;
  /** `null` solo en sanciones no pecuniarias. */
  base: FineBase | null;
  steps: FineStep[];
  /** `null` si la escala tiene un solo escalón (no hay reincidencia que contar). */
  recidivism: FineRecidivism | null;
  modifiers: FineModifier[];
  cap: FineAmountLimit | null;
  /** `null` = al peso más cercano. */
  rounding: FineRounding | null;
  /** Fundamento en texto cuando la regla no tiene citas (p. ej. definida por el administrador). */
  basis: string | null;
  citations: VerifiedCitation[];
  /**
   * Solo PSC; `null` en IPA. Las reglas confirmadas antes de existir el campo
   * no lo traen: se leen como `null` (sin exigencia).
   */
  conciliation?: FineConciliation | null;
  origin: FineRuleOrigin;
}

export const DEFAULT_ROUNDING: FineRounding = {
  mode: RoundingMode.Nearest,
  multiple: 1,
};

export const isPecuniary = (rule: FineRule): boolean =>
  rule.sanctionKind === FineSanctionKind.Pecuniary;

/** Unidades válidas para cada base. */
export const UNITS_BY_BASE: Record<FineBase, readonly FineUnit[]> = {
  [FineBase.MonthlyFee]: [FineUnit.Installments, FineUnit.Percent],
  [FineBase.FixedAmount]: [FineUnit.Pesos],
  [FineBase.MinimumWage]: [FineUnit.MinimumWages],
};

/** Unidades válidas para el tope reglamentario de cada base. */
export const CAP_UNITS_BY_BASE: Record<FineBase, readonly FineUnit[]> = {
  [FineBase.MonthlyFee]: [
    FineUnit.Installments,
    FineUnit.Percent,
    FineUnit.Pesos,
  ],
  [FineBase.FixedAmount]: [FineUnit.Pesos],
  [FineBase.MinimumWage]: [FineUnit.MinimumWages, FineUnit.Pesos],
};

const CAP_UNIT_ERRORS: Record<FineBase, string> = {
  [FineBase.MonthlyFee]:
    'con base en la cuota, el tope va en cuotas, porcentaje de la cuota o pesos.',
  [FineBase.FixedAmount]: 'con base en valor fijo, el tope va en pesos.',
  [FineBase.MinimumWage]:
    'con base en SMMLV, el tope va en salarios mínimos o en pesos.',
};

/** Error del tope reglamentario si su unidad no corresponde a la base; `null` si es válido. */
export const capUnitError = (base: FineBase, unit: FineUnit): string | null =>
  CAP_UNITS_BY_BASE[base].includes(unit) ? null : CAP_UNIT_ERRORS[base];

/** Si la regla necesita el SMMLV para calcular (base, escalones o tope en salarios mínimos). */
export const usesMinimumWage = (rule: FineRule): boolean =>
  rule.base === FineBase.MinimumWage ||
  rule.cap?.unit === FineUnit.MinimumWages ||
  rule.steps.some(
    (step) => !isMeasureStep(step) && step.unit === FineUnit.MinimumWages,
  );

/** Tope legal por multa (Ley 675 de 2001, art. 59, num. 2): dos cuotas. */
export const LEGAL_CAP_INSTALLMENTS = 2;
/** Tope legal de la suma de multas sucesivas por un mismo incumplimiento: diez cuotas. */
export const LEGAL_SUCCESSIVE_CAP_INSTALLMENTS = 10;
export const LEGAL_CAP_REFERENCE = 'Ley 675 de 2001, art. 59, num. 2';
