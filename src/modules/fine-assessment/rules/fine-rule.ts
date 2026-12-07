import type { VerifiedCitation } from '../../ai-context/agent-kit/labeled-sources';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';

export enum FineSanctionKind {
  Pecuniary = 'PECUNIARY',
  /** Publicación, restricción de uso de zonas comunes no esenciales...: no se tasa en dinero. */
  NonPecuniary = 'NON_PECUNIARY',
}

export enum FineBase {
  /** Cuota mensual de expensa común de la unidad. */
  MonthlyFee = 'MONTHLY_FEE',
  FixedAmount = 'FIXED_AMOUNT',
}

export enum FineUnit {
  /** Número de cuotas de la expensa común. */
  Installments = 'INSTALLMENTS',
  /** Porcentaje de la cuota de la expensa común. */
  Percent = 'PERCENT',
  Pesos = 'PESOS',
}

export enum RecidivismSubject {
  Unit = 'UNIT',
  Owner = 'OWNER',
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

/** Escalón de la escala: aplica desde la ocurrencia `fromOccurrence` (1 = primera vez). */
export interface FineStep {
  fromOccurrence: number;
  value: number;
  unit: FineUnit;
}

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
  nonPecuniaryMeasure: string | null;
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
};

/** Tope legal por multa (Ley 675 de 2001, art. 59, num. 2): dos cuotas. */
export const LEGAL_CAP_INSTALLMENTS = 2;
/** Tope legal de la suma de multas sucesivas por un mismo incumplimiento: diez cuotas. */
export const LEGAL_SUCCESSIVE_CAP_INSTALLMENTS = 10;
export const LEGAL_CAP_REFERENCE = 'Ley 675 de 2001, art. 59, num. 2';
