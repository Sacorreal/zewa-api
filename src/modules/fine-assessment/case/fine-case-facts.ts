import type { FineFacts } from '../rules/fine-calculator';
import type { ConciliationFacts } from '../rules/fine-conciliation';
import type { FineCaseFile } from './fine-case-file';

/** Conducta y modificadores con los que se tasa un hecho PSC. */
export interface ConductSelection {
  conductKey: string;
  modifierKeys: readonly string[];
}

/**
 * Hechos del cálculo a partir del expediente. El propio proceso nunca cuenta
 * como su antecedente.
 */
export const factsOf = (
  caseFile: FineCaseFile,
  conduct: ConductSelection | null,
): FineFacts => ({
  processType: caseFile.type,
  conductKey: conduct?.conductKey ?? null,
  occurredOn: caseFile.occurredOn,
  propertyId: caseFile.propertyId,
  ownerIds: caseFile.ownerIds,
  respondentIds: caseFile.respondentIds,
  monthlyFee: caseFile.monthlyFee,
  precedents: caseFile.precedents.filter(
    ({ processId }) => processId !== caseFile.processId,
  ),
  successiveAmounts: caseFile.successiveAmounts,
  modifierKeys: [...(conduct?.modifierKeys ?? [])],
});

/** Hechos con los que se decide si el expediente pasa por la conciliación previa. */
export const conciliationFactsOf = (
  caseFile: FineCaseFile,
  conduct: ConductSelection | null,
): ConciliationFacts => ({
  ...factsOf(caseFile, conduct),
  hasAffectedParty: caseFile.hasAffectedParty,
  breachedAgreementOf: caseFile.breachedAgreementOf,
});
