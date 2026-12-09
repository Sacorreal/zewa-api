import type { VerifiedCitation } from '../../ai-context/agent-kit/labeled-sources';
import { type FineFacts, occurrenceOf } from './fine-calculator';
import { ConciliationRequirement, type FineRule } from './fine-rule';
import { ordinal } from './fine-wording';

/** Hechos del expediente que deciden si pasa por la conciliación previa. */
export interface ConciliationFacts extends FineFacts {
  hasAffectedParty: boolean;
  /** Expediente conciliado cuyo acuerdo se incumplió; con valor, nunca hay conciliación. */
  breachedAgreementOf: string | null;
}

export interface ConciliationDecision {
  required: boolean;
  /** Motivo en español, que se guarda en el expediente. */
  reason: string;
  /** Citas de la regla que exige la conciliación (`[FUNDAMENTO CONCILIACION]`); vacío si no se exige. */
  citations: VerifiedCitation[];
}

const notRequired = (reason: string): ConciliationDecision => ({
  required: false,
  reason,
  citations: [],
});

/**
 * Decide, sin LLM, si un expediente PSC pasa por la conciliación previa ante
 * el comité de convivencia (Ley 675 de 2001, art. 58), con la regla de la
 * conducta **confirmada** y los hechos del expediente. La ocurrencia se cuenta
 * con la misma reincidencia en firme de la tasación.
 */
export function requiresConciliation(
  rule: FineRule | null,
  facts: ConciliationFacts,
): ConciliationDecision {
  if (!rule) {
    return notRequired('No hay una conducta confirmada con la que decidir.');
  }
  if (facts.breachedAgreementOf) {
    return notRequired(
      'El expediente nace del incumplimiento de un acuerdo conciliado: no vuelve a la conciliación.',
    );
  }
  const conciliation = rule.conciliation ?? null;
  if (conciliation?.requirement !== ConciliationRequirement.Required) {
    return notRequired(
      'La regla de la conducta no exige la conciliación previa.',
    );
  }
  const { onlyWithAffectedParty, upToOccurrence } = conciliation.conditions;
  if (onlyWithAffectedParty && !facts.hasAffectedParty) {
    return notRequired(
      'La regla solo exige la conciliación cuando hay parte afectada, y el expediente no la registra.',
    );
  }
  if (upToOccurrence !== null) {
    const { occurrence } = occurrenceOf(rule, facts);
    if (occurrence > upToOccurrence) {
      return notRequired(
        `La regla solo exige la conciliación hasta la ${ordinal(upToOccurrence)} ocurrencia, y esta es la ${ordinal(occurrence)}.`,
      );
    }
  }
  return {
    required: true,
    reason: 'La regla de la conducta confirmada exige la conciliación previa.',
    citations: conciliation.citations,
  };
}
