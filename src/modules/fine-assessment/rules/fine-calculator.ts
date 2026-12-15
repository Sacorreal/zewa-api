import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  DEFAULT_ROUNDING,
  type FineAmountLimit,
  FineBase,
  type FineModifier,
  FineModifierKind,
  type FineRounding,
  type FineRule,
  FineSanctionKind,
  type FineStep,
  FineUnit,
  isMeasureStep,
  type MonetaryStep,
  type NonPecuniaryMeasure,
  LEGAL_CAP_INSTALLMENTS,
  LEGAL_SUCCESSIVE_CAP_INSTALLMENTS,
  RecidivismScope,
  RecidivismSubject,
  RoundingMode,
  usesMinimumWage,
} from './fine-rule';
import { amountWording, basisWording, ordinal } from './fine-wording';

/** Sanción anterior **en firme** del conjunto (la firmeza la decide el flujo que la aporta). */
export interface FinePrecedent {
  processId: string;
  code: string;
  type: SanctionProcessType;
  /** Conducta del catálogo (PSC); `null` en IPA. */
  conductKey: string | null;
  /** Fecha del hecho, `AAAA-MM-DD`. */
  occurredOn: string;
  propertyId: string;
  ownerIds: string[];
  /** Responsables del proceso (en IPA, los propietarios). */
  respondentIds: string[];
}

/** Hechos que aporta el sistema; el modelo nunca los produce. */
export interface FineFacts {
  processType: SanctionProcessType;
  conductKey: string | null;
  /** Fecha del hecho, `AAAA-MM-DD` (en IPA, la de la asamblea). */
  occurredOn: string;
  propertyId: string;
  ownerIds: string[];
  /** Responsables del proceso (en IPA, los propietarios). */
  respondentIds: string[];
  /** Cuota mensual de expensa común de la unidad, en pesos. */
  monthlyFee: number | null;
  precedents: FinePrecedent[];
  /** Multas sucesivas ya impuestas por el mismo incumplimiento, en pesos. */
  successiveAmounts: number[];
  /** Agravantes y atenuantes confirmados (claves de la regla). */
  modifierKeys: string[];
}

/**
 * Valores de referencia de ZEWA vigentes en el año de la imposición (el de la
 * tasación), no en el del hecho: los aporta la plataforma, no el expediente.
 */
export interface FineReferences {
  /** Año, en Colombia, en que se impone (tasa) la multa. */
  year: number;
  /** SMMLV de ese año en pesos; `null` si ZEWA aún no lo registra. */
  minimumWage: number | null;
}

/** SMMLV con el que se tasó una multa. */
export interface MinimumWageReference {
  year: number;
  amount: number;
}

/** Montos de referencia con los que se convierten las cantidades a pesos. */
export interface FineBaseValues {
  monthlyFee: number;
  minimumWage: number | null;
}

export enum FineCapKind {
  Regulation = 'REGULATION',
  LegalPerFine = 'LEGAL_PER_FINE',
  LegalSuccessive = 'LEGAL_SUCCESSIVE',
}

export interface FineCapCheck {
  kind: FineCapKind;
  amount: number;
}

export interface FineBreakdown {
  ruleKey: string;
  base: FineBase;
  monthlyFee: number;
  /** SMMLV usado si la regla lo necesita; ausente en los desgloses anteriores a la base SMMLV. */
  minimumWage?: MinimumWageReference | null;
  occurrence: number;
  precedents: CountedPrecedent[];
  step: MonetaryStep;
  stepAmount: number;
  modifiers: Omit<FineModifier, 'citations'>[];
  modifiersPercent: number;
  adjustedAmount: number;
  rounding: FineRounding;
  roundedAmount: number;
  caps: FineCapCheck[];
  appliedCap: FineCapKind | null;
  amount: number;
  /** «dos (2) cuotas de la expensa común por reincidencia (2.ª ocurrencia)». */
  equivalence: string;
  /** Fuente de la regla aplicada, para `[FUNDAMENTO TASACION]`. */
  basis: string;
}

export type CountedPrecedent = Pick<
  FinePrecedent,
  'processId' | 'code' | 'occurredOn'
>;

/** Escalón no pecuniario aplicado: la medida, sin valor en pesos. */
export interface FineMeasureOutcome {
  kind: 'NON_PECUNIARY';
  ruleKey: string;
  measure: NonPecuniaryMeasure;
  occurrence: number;
  precedents: CountedPrecedent[];
  /** Fuente de la regla aplicada, para `[FUNDAMENTO TASACION]`. */
  basis: string;
}

/** Desglose de una medida fijada en el expediente (sin `kind`). */
export type FineMeasureBreakdown = Omit<FineMeasureOutcome, 'kind'>;

/** Desglose que se guarda al fijar la sanción: multa o medida. */
export type FixedFineBreakdown = FineBreakdown | FineMeasureBreakdown;

export type FineCalculation =
  | { kind: 'ASSESSED'; breakdown: FineBreakdown }
  | FineMeasureOutcome
  | { kind: 'BLOCKED'; missing: string[] };

/** Antecedentes que cuentan y ocurrencia que resulta (1 = primera vez). */
export interface FineOccurrence {
  occurrence: number;
  precedents: CountedPrecedent[];
}

export const MISSING_MONTHLY_FEE =
  'La unidad no tiene registrada la cuota de expensa común; sin ella no se puede calcular ni verificar el tope legal.';

export const missingMinimumWage = (year: number): string =>
  `ZEWA aún no tiene registrado el salario mínimo mensual legal vigente (SMMLV) de ${year}; sin él no se puede calcular la multa.`;

const blocked = (...missing: string[]): FineCalculation => ({
  kind: 'BLOCKED',
  missing,
});

/** `AAAA-MM-DD` menos `months` meses calendario (el día se ajusta al fin de mes). */
export function monthsBefore(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

const sharesAny = (a: readonly string[], b: readonly string[]): boolean =>
  a.some((id) => b.includes(id));

function sameSubject(
  precedent: FinePrecedent,
  subject: RecidivismSubject,
  facts: FineFacts,
): boolean {
  switch (subject) {
    case RecidivismSubject.Unit:
      return precedent.propertyId === facts.propertyId;
    case RecidivismSubject.Owner:
      return sharesAny(precedent.ownerIds, facts.ownerIds);
    case RecidivismSubject.Respondent:
      return sharesAny(precedent.respondentIds, facts.respondentIds);
  }
}

function countsAsPrecedent(
  precedent: FinePrecedent,
  rule: FineRule,
  facts: FineFacts,
): boolean {
  const recidivism = rule.recidivism;
  if (!recidivism) return false;
  const since = monthsBefore(facts.occurredOn, recidivism.windowMonths);
  if (precedent.occurredOn < since || precedent.occurredOn > facts.occurredOn) {
    return false;
  }
  if (!sameSubject(precedent, recidivism.subject, facts)) return false;
  switch (recidivism.scope) {
    case RecidivismScope.AnySanction:
      return true;
    case RecidivismScope.SameProcessType:
      return precedent.type === facts.processType;
    case RecidivismScope.SameConduct:
      return (
        precedent.type === facts.processType &&
        precedent.conductKey === facts.conductKey
      );
  }
}

const stepFor = (steps: readonly FineStep[], occurrence: number): FineStep =>
  [...steps]
    .sort((a, b) => a.fromOccurrence - b.fromOccurrence)
    .filter((step) => step.fromOccurrence <= occurrence)
    .at(-1)!;

/**
 * Ocurrencia del hecho según la reincidencia **en firme** de la regla. La
 * comparten la tasación y la decisión de conciliación, para que ambas cuenten
 * los mismos antecedentes.
 */
export function occurrenceOf(rule: FineRule, facts: FineFacts): FineOccurrence {
  const precedents = facts.precedents
    .filter((precedent) => countsAsPrecedent(precedent, rule, facts))
    .map(({ processId, code, occurredOn }) => ({
      processId,
      code,
      occurredOn,
    }));
  return { occurrence: precedents.length + 1, precedents };
}

export const LEGACY_NON_PECUNIARY_RULE = (key: string) =>
  `La regla «${key}» se confirmó con el formato anterior de sanciones no pecuniarias: confirma una versión nueva de la tabla de tasación.`;

/** Valor en pesos (con centavos) de una cantidad expresada en la unidad dada. */
export function toPesos(
  limit: FineAmountLimit,
  { monthlyFee, minimumWage }: FineBaseValues,
): number {
  switch (limit.unit) {
    case FineUnit.Installments:
      return monthlyFee * limit.value;
    case FineUnit.Percent:
      return (monthlyFee * limit.value) / 100;
    case FineUnit.Pesos:
      return limit.value;
    case FineUnit.MinimumWages:
      if (minimumWage === null) {
        throw new Error('Falta el SMMLV para convertir la cantidad a pesos.');
      }
      return minimumWage * limit.value;
  }
}

/** Redondeo en centavos para no arrastrar errores de coma flotante. */
export function roundAmount(amount: number, rounding: FineRounding): number {
  const cents = Math.round(amount * 100);
  const step = rounding.multiple * 100;
  const operation = {
    [RoundingMode.Nearest]: Math.round,
    [RoundingMode.Up]: Math.ceil,
    [RoundingMode.Down]: Math.floor,
  }[rounding.mode];
  return (operation(cents / step) * step) / 100;
}

const wholePesos = (amount: number): number =>
  Math.floor(Math.round(amount * 100) / 100);

function capChecks(
  rule: FineRule,
  facts: FineFacts,
  values: FineBaseValues,
): FineCapCheck[] {
  const { monthlyFee } = values;
  const checks: FineCapCheck[] = [];
  if (rule.cap) {
    checks.push({
      kind: FineCapKind.Regulation,
      amount: wholePesos(toPesos(rule.cap, values)),
    });
  }
  checks.push({
    kind: FineCapKind.LegalPerFine,
    amount: wholePesos(monthlyFee * LEGAL_CAP_INSTALLMENTS),
  });
  if (facts.successiveAmounts.length) {
    const used = facts.successiveAmounts.reduce((sum, value) => sum + value, 0);
    checks.push({
      kind: FineCapKind.LegalSuccessive,
      amount: Math.max(
        0,
        wholePesos(monthlyFee * LEGAL_SUCCESSIVE_CAP_INSTALLMENTS - used),
      ),
    });
  }
  return checks;
}

function equivalenceOf(
  step: MonetaryStep,
  occurrence: number,
  modifiersPercent: number,
  appliedCap: FineCapKind | null,
  amount: number,
  rule: FineRule,
): string {
  if (appliedCap === FineCapKind.LegalPerFine) {
    return `${amountWording(LEGAL_CAP_INSTALLMENTS, FineUnit.Installments)}, tope legal por multa`;
  }
  if (appliedCap === FineCapKind.Regulation && rule.cap) {
    return `${amountWording(rule.cap.value, rule.cap.unit)}, tope del reglamento`;
  }
  if (appliedCap === FineCapKind.LegalSuccessive) {
    return `${amountWording(amount, FineUnit.Pesos)}, saldo del tope legal de multas sucesivas (${amountWording(LEGAL_SUCCESSIVE_CAP_INSTALLMENTS, FineUnit.Installments)})`;
  }
  const parts = [amountWording(step.value, step.unit)];
  if (occurrence > 1) {
    parts.push(`por reincidencia (${ordinal(occurrence)} ocurrencia)`);
  }
  if (modifiersPercent) {
    const sign = modifiersPercent > 0 ? '+' : '−';
    parts.push(
      `ajustada por agravantes y atenuantes (${sign}${Math.abs(modifiersPercent)} %)`,
    );
  }
  return parts.join(' ');
}

/**
 * Tasa una multa con una regla confirmada, los hechos del sistema y los
 * valores de referencia del año de la imposición. Es pura: sin base de datos
 * ni modelo de lenguaje. Nunca supera los topes de la Ley 675 de 2001 (art.
 * 59), que se miden siempre contra la cuota de la unidad aunque la base sea el
 * SMMLV, y si falta un dato no supone ninguno.
 */
export function calculateFine(
  rule: FineRule,
  facts: FineFacts,
  references: FineReferences,
): FineCalculation {
  if (rule.steps.length === 0) {
    return blocked(
      rule.sanctionKind === FineSanctionKind.NonPecuniary
        ? LEGACY_NON_PECUNIARY_RULE(rule.key)
        : `La regla «${rule.key}» no tiene base ni escala de valores.`,
    );
  }
  if (rule.steps.length > 1 && !rule.recidivism) {
    return blocked(
      `La regla «${rule.key}» tiene escala por reincidencia pero no define la ventana de antecedentes.`,
    );
  }
  const unknownModifiers = facts.modifierKeys.filter(
    (key) => !rule.modifiers.some((modifier) => modifier.key === key),
  );
  if (unknownModifiers.length) {
    return blocked(
      `Agravantes o atenuantes que no están en la regla «${rule.key}»: ${unknownModifiers.join(', ')}.`,
    );
  }

  const { occurrence, precedents } = occurrenceOf(rule, facts);
  const step = stepFor(rule.steps, occurrence);
  if (isMeasureStep(step)) {
    return {
      kind: 'NON_PECUNIARY',
      ruleKey: rule.key,
      measure: step.measure,
      occurrence,
      precedents,
      basis: basisWording(rule.citations, rule.basis, false),
    };
  }
  if (!rule.base) {
    return blocked(`La regla «${rule.key}» no tiene base del cálculo.`);
  }
  const needsMinimumWage = usesMinimumWage(rule);
  const minimumWage: MinimumWageReference | null =
    needsMinimumWage && references.minimumWage
      ? { year: references.year, amount: references.minimumWage }
      : null;
  const missing = [
    ...(facts.monthlyFee === null || facts.monthlyFee <= 0
      ? [MISSING_MONTHLY_FEE]
      : []),
    ...(needsMinimumWage && !minimumWage
      ? [missingMinimumWage(references.year)]
      : []),
  ];
  if (facts.monthlyFee === null || missing.length) return blocked(...missing);

  const monthlyFee = facts.monthlyFee;
  const values: FineBaseValues = {
    monthlyFee,
    minimumWage: minimumWage?.amount ?? null,
  };
  const stepAmount = toPesos(step, values);

  const modifiers = rule.modifiers
    .filter((modifier) => facts.modifierKeys.includes(modifier.key))
    .map(({ key, label, kind, percent }) => ({ key, label, kind, percent }));
  const modifiersPercent = modifiers.reduce(
    (sum, { kind, percent }) =>
      sum + (kind === FineModifierKind.Aggravating ? percent : -percent),
    0,
  );
  const adjustedAmount = Math.max(
    0,
    (stepAmount * (100 + modifiersPercent)) / 100,
  );
  const rounding = rule.rounding ?? DEFAULT_ROUNDING;
  const roundedAmount = roundAmount(adjustedAmount, rounding);

  const caps = capChecks(rule, facts, values);
  const binding = caps.reduce<FineCapCheck | null>(
    (lowest, cap) =>
      cap.amount < roundedAmount && (!lowest || cap.amount < lowest.amount)
        ? cap
        : lowest,
    null,
  );
  const amount = binding ? binding.amount : wholePesos(roundedAmount);
  const appliedCap = binding?.kind ?? null;
  const legallyCapped =
    appliedCap === FineCapKind.LegalPerFine ||
    appliedCap === FineCapKind.LegalSuccessive;

  return {
    kind: 'ASSESSED',
    breakdown: {
      ruleKey: rule.key,
      base: rule.base,
      monthlyFee,
      minimumWage,
      occurrence,
      precedents,
      step,
      stepAmount,
      modifiers,
      modifiersPercent,
      adjustedAmount,
      rounding,
      roundedAmount,
      caps,
      appliedCap,
      amount,
      equivalence: equivalenceOf(
        step,
        occurrence,
        modifiersPercent,
        appliedCap,
        amount,
        rule,
      ),
      basis: basisWording(rule.citations, rule.basis, legallyCapped),
    },
  };
}
