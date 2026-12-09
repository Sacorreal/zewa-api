import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  ConciliationRequirement,
  FineBase,
  type FineRule,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
  isMeasureStep,
  LEGAL_CAP_INSTALLMENTS,
  type MonetaryStep,
  RecidivismSubject,
  UNITS_BY_BASE,
} from './fine-rule';

/** Alcance de una tabla: la del conjunto o la de una asamblea (solo reglas IPA). */
export type FineScheduleScope = 'TENANT' | 'ASSEMBLY';

const MAX_RULE_PERCENT = 100 * LEGAL_CAP_INSTALLMENTS;

const isCoexistence = (rule: FineRule): boolean =>
  rule.processType === SanctionProcessType.Coexistence;

const monetaryStepsOf = (rule: FineRule): MonetaryStep[] =>
  rule.steps.filter((step): step is MonetaryStep => !isMeasureStep(step));

function scaleErrors(rule: FineRule, label: string): string[] {
  if (!rule.steps.length) return [`${label}: define al menos un escalón.`];
  const errors: string[] = [];
  const sorted = [...rule.steps].sort(
    (a, b) => a.fromOccurrence - b.fromOccurrence,
  );
  if (sorted[0].fromOccurrence !== 1) {
    errors.push(`${label}: la escala debe empezar en la primera ocurrencia.`);
  }
  sorted.forEach((step, index) => {
    if (index > 0 && step.fromOccurrence === sorted[index - 1].fromOccurrence) {
      errors.push(
        `${label}: hay dos escalones para la ocurrencia ${step.fromOccurrence}.`,
      );
    }
  });
  if (rule.steps.length > 1 && !rule.recidivism) {
    errors.push(
      `${label}: la escala por reincidencia necesita la ventana, el sujeto y el alcance de los antecedentes.`,
    );
  }
  return errors;
}

/** Escalones no pecuniarios: solo PSC, con la medida descrita. */
function measureErrors(rule: FineRule, label: string): string[] {
  const measures = rule.steps.filter(isMeasureStep);
  if (!measures.length) return [];
  if (!isCoexistence(rule)) {
    return [
      `${label}: solo las conductas de convivencia admiten escalones no pecuniarios.`,
    ];
  }
  return measures.some(({ measure }) => !measure.description.trim())
    ? [`${label}: describe la medida no pecuniaria de cada escalón.`]
    : [];
}

/**
 * Coherencia de la clase de sanción con la escala: una regla pecuniaria tiene
 * al menos un escalón en dinero (y su base); una no pecuniaria, solo medidas.
 */
function kindErrors(rule: FineRule, label: string): string[] {
  const monetary = monetaryStepsOf(rule);
  if (rule.sanctionKind === FineSanctionKind.NonPecuniary) {
    return monetary.length || rule.base
      ? [
          `${label}: una sanción no pecuniaria solo lleva medidas, sin base ni valores en dinero.`,
        ]
      : [];
  }
  if (!monetary.length) {
    return [
      `${label}: una sanción pecuniaria necesita al menos un valor en dinero.`,
    ];
  }
  if (!rule.base) return [`${label}: indica la base del cálculo.`];
  const allowed = UNITS_BY_BASE[rule.base];
  const errors = monetary
    .filter(({ unit }) => !allowed.includes(unit))
    .map(
      ({ unit }) =>
        `${label}: la unidad ${unit} no corresponde a la base ${rule.base}.`,
    );
  if (
    rule.cap &&
    rule.base === FineBase.FixedAmount &&
    rule.cap.unit !== FineUnit.Pesos
  ) {
    errors.push(`${label}: con base en valor fijo, el tope va en pesos.`);
  }
  return errors;
}

function conciliationErrors(rule: FineRule, label: string): string[] {
  const conciliation = rule.conciliation ?? null;
  if (!isCoexistence(rule)) {
    return conciliation
      ? [`${label}: la regla IPA no lleva exigencia de conciliación previa.`]
      : [];
  }
  if (!conciliation) {
    return [
      `${label}: indica si el reglamento exige la conciliación previa ante el comité de convivencia.`,
    ];
  }
  const { onlyWithAffectedParty, upToOccurrence } = conciliation.conditions;
  if (conciliation.requirement === ConciliationRequirement.NotRequired) {
    return onlyWithAffectedParty || upToOccurrence !== null
      ? [`${label}: si la conciliación no se exige, no lleva condiciones.`]
      : [];
  }
  const errors: string[] = [];
  if (upToOccurrence !== null && upToOccurrence < 1) {
    errors.push(
      `${label}: la conciliación se exige a partir de la primera ocurrencia.`,
    );
  }
  if (rule.origin === FineRuleOrigin.Agent && !conciliation.citations.length) {
    errors.push(
      `${label}: la exigencia de conciliación previa no tiene cita válida. Asúmela como regla del administrador o cámbiala.`,
    );
  }
  return errors;
}

function ruleErrors(rule: FineRule, scope: FineScheduleScope): string[] {
  const label = `Regla «${rule.key}»`;
  const errors = [
    ...scaleErrors(rule, label),
    ...measureErrors(rule, label),
    ...kindErrors(rule, label),
    ...conciliationErrors(rule, label),
  ];
  if (
    rule.recidivism?.subject === RecidivismSubject.Respondent &&
    !isCoexistence(rule)
  ) {
    errors.push(
      `${label}: la reincidencia del responsable solo aplica a conductas de convivencia.`,
    );
  }
  if (
    scope === 'ASSEMBLY' &&
    rule.processType !== SanctionProcessType.AssemblyParticipation
  ) {
    errors.push(
      `${label}: la tabla de una asamblea solo admite la regla de participación en la asamblea (IPA).`,
    );
  }
  if (isCoexistence(rule) && !rule.conduct) {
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
        monetaryStepsOf(rule).some(({ value, unit }) => exceeds(value, unit)) ||
        (rule.cap !== null && exceeds(rule.cap.value, rule.cap.unit)),
    )
    .map(
      (rule) =>
        `La regla «${rule.key}» supera el tope legal de dos cuotas por multa (Ley 675 de 2001, art. 59): al tasar se limitará a ese tope.`,
    );
}

/** Reglas que exigen la conciliación previa (la tabla las admite solo con la etapa habilitada). */
export const conciliationRequiredRules = (
  rules: readonly FineRule[],
): FineRule[] =>
  rules.filter(
    ({ conciliation }) =>
      conciliation?.requirement === ConciliationRequirement.Required,
  );
