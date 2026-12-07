import type { FineCaseFile } from '../case/fine-case-file';
import { factsOf } from '../case/fine-case-facts';
import { calculateFine, type FineCalculation } from '../rules/fine-calculator';
import type { FineRule } from '../rules/fine-rule';
import {
  ClassificationOutcome,
  type VerifiedClassification,
} from './fine-classification-result';

export enum SuggestionKind {
  Proposed = 'PROPOSED',
  Alternative = 'ALTERNATIVE',
}

/**
 * Monto sugerido para una conducta de la propuesta del agente. No es el valor
 * de la multa: se fija solo después de que el Consejo confirma la conducta.
 */
export interface FineSuggestion {
  kind: SuggestionKind;
  conductKey: string;
  conductName: string;
  modifierKeys: string[];
  calculation: FineCalculation;
}

export interface FineClassificationResult extends VerifiedClassification {
  /** Vacío si el resultado es `INCONCLUSIVE`: sin clasificación no hay valor. */
  suggestions: FineSuggestion[];
}

/**
 * Montos sugeridos con los mismos datos y reglas con los que se tasará:
 * la conducta propuesta con sus agravantes y atenuantes acreditados, y cada
 * alternativa sin modificadores (el agente solo los acredita para la
 * propuesta). Determinista: no llama al modelo.
 */
export function suggestAmounts(
  classification: VerifiedClassification,
  catalog: readonly FineRule[],
  caseFile: FineCaseFile,
): FineSuggestion[] {
  if (
    classification.outcome !== ClassificationOutcome.Classified ||
    !classification.conductKey
  ) {
    return [];
  }
  const candidates = [
    {
      kind: SuggestionKind.Proposed,
      conductKey: classification.conductKey,
      modifierKeys: classification.modifiers.map(({ key }) => key),
    },
    ...classification.alternatives.map(({ conductKey }) => ({
      kind: SuggestionKind.Alternative,
      conductKey,
      modifierKeys: [] as string[],
    })),
  ];
  return candidates.flatMap((candidate) => {
    const rule = catalog.find(({ key }) => key === candidate.conductKey);
    if (!rule) return [];
    return [
      {
        ...candidate,
        conductName: rule.conduct?.name ?? rule.key,
        calculation: calculateFine(rule, factsOf(caseFile, candidate)),
      },
    ];
  });
}
