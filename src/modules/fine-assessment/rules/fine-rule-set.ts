import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  FineBase,
  type FineRule,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
  LEGAL_CAP_INSTALLMENTS,
  UNITS_BY_BASE,
} from './fine-rule';

/** Alcance de una tabla: la del conjunto o la de una asamblea (solo reglas IPA). */
export type FineScheduleScope = 'TENANT' | 'ASSEMBLY';

const MAX_RULE_PERCENT = 100 * LEGAL_CAP_INSTALLMENTS;

function stepErrors(rule: FineRule): string[] {
  const label = `Regla «${rule.key}»`;
  if (rule.sanctionKind === FineSanctionKind.NonPecuniary) {
    const errors: string[] = [];
    if (!rule.nonPecuniaryMeasure?.trim()) {
      errors.push(`${label}: describe la medida no pecuniaria.`);
    }
    if (rule.steps.length || rule.base) {
      errors.push(
        `${label}: una sanción no pecuniaria no lleva base ni escala de valores.`,
      );
    }
    return errors;
  }
  if (!rule.base) return [`${label}: indica la base del cálculo.`];
  if (!rule.steps.length) return [`${label}: define al menos un valor.`];

  const errors: string[] = [];
  const allowed = UNITS_BY_BASE[rule.base];
  const sorted = [...rule.steps].sort(
    (a, b) => a.fromOccurrence - b.fromOccurrence,
  );
  if (sorted[0].fromOccurrence !== 1) {
    errors.push(`${label}: la escala debe empezar en la primera ocurrencia.`);
  }
  sorted.forEach((step, index) => {
    if (index > 0 && step.fromOccurrence === sorted[index - 1].fromOccurrence) {
      errors.push(
        `${label}: hay dos valores para la ocurrencia ${step.fromOccurrence}.`,
      );
    }
    if (!allowed.includes(step.unit)) {
      errors.push(
        `${label}: la unidad ${step.unit} no corresponde a la base ${rule.base}.`,
      );
    }
  });
  if (rule.steps.length > 1 && !rule.recidivism) {
    errors.push(
      `${label}: la escala por reincidencia necesita la ventana, el sujeto y el alcance de los antecedentes.`,
    );
  }
  if (
    rule.cap &&
    rule.base === FineBase.FixedAmount &&
    rule.cap.unit !== FineUnit.Pesos
  ) {
    errors.push(`${label}: con base en valor fijo, el tope va en pesos.`);
  }
  return errors;
}

function ruleErrors(rule: FineRule, scope: FineScheduleScope): string[] {
  const label = `Regla «${rule.key}»`;
  const errors = stepErrors(rule);
  if (
    scope === 'ASSEMBLY' &&
    rule.processType !== SanctionProcessType.AssemblyParticipation
  ) {
    errors.push(
      `${label}: la tabla de una asamblea solo admite la regla de participación en la asamblea (IPA).`,
    );
  }
  if (rule.processType === SanctionProcessType.Coexistence && !rule.conduct) {
    errors.push(`${label}: nombra y describe la conducta de convivencia.`);
  }
  if (
    rule.processType === SanctionProcessType.AssemblyParticipation &&
    rule.conduct
  ) {
    errors.push(`${label}: la regla IPA no lleva conducta del catálogo.`);
  }
  if (rule.origin === FineRuleOrigin.Agent && !rule.citations.length) {
    errors.push(
      `${label}: no tiene cita válida a los documentos del conjunto. Asúmela como regla del administrador o elimínala.`,
    );
  }
  const modifierKeys = rule.modifiers.map(({ key }) => key);
  if (new Set(modifierKeys).size !== modifierKeys.length) {
    errors.push(`${label}: hay agravantes o atenuantes con la misma clave.`);
  }
  if (
    rule.modifiers.length &&
    rule.sanctionKind === FineSanctionKind.NonPecuniary
  ) {
    errors.push(
      `${label}: una sanción no pecuniaria no lleva agravantes ni atenuantes.`,
    );
  }
  return errors;
}

/** Validación semántica de una tabla antes de confirmarla (la forma ya la validó el DTO). */
export function validateRuleSet(
  rules: readonly FineRule[],
  scope: FineScheduleScope,
): string[] {
  const errors: string[] = [];
  if (!rules.length) errors.push('La tabla debe tener al menos una regla.');
  const keys = rules.map(({ key }) => key);
  const repeated = keys.filter((key, index) => keys.indexOf(key) !== index);
  if (repeated.length) {
    errors.push(
      `Claves de regla repetidas: ${[...new Set(repeated)].join(', ')}.`,
    );
  }
  const ipaRules = rules.filter(
    ({ processType }) =>
      processType === SanctionProcessType.AssemblyParticipation,
  );
  if (ipaRules.length > 1) {
    errors.push('La tabla admite una sola regla IPA.');
  }
  return [...errors, ...rules.flatMap((rule) => ruleErrors(rule, scope))];
}

/**
 * Avisos (no errores): valores que superan el tope legal por multa. Al tasar
 * se limitan a ese tope; la tabla se confirma igual porque refleja el reglamento.
 */
export function legalCapWarnings(rules: readonly FineRule[]): string[] {
  const exceeds = (value: number, unit: FineUnit): boolean =>
    (unit === FineUnit.Installments && value > LEGAL_CAP_INSTALLMENTS) ||
    (unit === FineUnit.Percent && value > MAX_RULE_PERCENT);
  return rules
    .filter(
      (rule) =>
        rule.steps.some(({ value, unit }) => exceeds(value, unit)) ||
        (rule.cap !== null && exceeds(rule.cap.value, rule.cap.unit)),
    )
    .map(
      (rule) =>
        `La regla «${rule.key}» supera el tope legal de dos cuotas por multa (Ley 675 de 2001, art. 59): al tasar se limitará a ese tope.`,
    );
}
