import type { FineCaseFile } from '../case/fine-case-file';
import {
  type ConductSelection,
  conciliationFactsOf,
  factsOf,
} from '../case/fine-case-facts';
import {
  calculateFine,
  type FineCalculation,
  type FineReferences,
} from '../rules/fine-calculator';
import {
  type ConciliationDecision,
  requiresConciliation,
} from '../rules/fine-conciliation';
import type { FineRule } from '../rules/fine-rule';

/** Consecuencia de clasificar el hecho en una conducta: el valor (o la medida) y la conciliación. */
export interface ConductEvaluation {
  calculation: FineCalculation;
  conciliation: ConciliationDecision;
}

/**
 * Lo que resultaría de clasificar el expediente en `rule` con esos
 * modificadores, con los mismos hechos que la tasación y la decisión de
 * conciliación (CA-24). Determinista: no llama al modelo.
 */
export function evaluateConduct(
  rule: FineRule,
  caseFile: FineCaseFile,
  modifierKeys: readonly string[],
  references: FineReferences,
): ConductEvaluation {
  const selection: ConductSelection = { conductKey: rule.key, modifierKeys };
  return {
    calculation: calculateFine(rule, factsOf(caseFile, selection), references),
    conciliation: requiresConciliation(
      rule,
      conciliationFactsOf(caseFile, selection),
    ),
  };
}
