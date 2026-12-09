import { ConciliationRequirement, type FineRule } from '../rules/fine-rule';
import type { VerifiedProposedRule } from './fine-schedule-proposal';

interface ConciliationTerms {
  requirement: ConciliationRequirement | null;
  onlyWithAffectedParty: boolean;
  upToOccurrence: number | null;
}

const confirmedTerms = ({ conciliation }: FineRule): ConciliationTerms => ({
  requirement: conciliation?.requirement ?? null,
  onlyWithAffectedParty:
    conciliation?.conditions.onlyWithAffectedParty ?? false,
  upToOccurrence: conciliation?.conditions.upToOccurrence ?? null,
});

/** Las propuestas guardadas antes de existir el campo no traen `conciliation`. */
const proposedTerms = (rule: VerifiedProposedRule): ConciliationTerms => {
  const conciliation = rule.conciliation as
    VerifiedProposedRule['conciliation'] | undefined;
  return {
    requirement: conciliation?.requirement ?? null,
    onlyWithAffectedParty: conciliation?.onlyWithAffectedParty ?? false,
    upToOccurrence: conciliation?.upToOccurrence ?? null,
  };
};

const sameTerms = (a: ConciliationTerms, b: ConciliationTerms): boolean =>
  a.requirement === b.requirement &&
  a.onlyWithAffectedParty === b.onlyWithAffectedParty &&
  a.upToOccurrence === b.upToOccurrence;

/**
 * Claves de las reglas cuya exigencia de conciliación confirmada se aparta de
 * la que propuso el agente (AGENTE TASADOR, apartado 3.1): apartarse exige
 * justificación. Las reglas que el agente no propuso no se comparan.
 */
export function conciliationDeviations(
  confirmed: readonly FineRule[],
  proposed: readonly VerifiedProposedRule[],
): string[] {
  return confirmed.flatMap((rule) => {
    const original = proposed.find(({ key }) => key === rule.key);
    if (!original) return [];
    return sameTerms(confirmedTerms(rule), proposedTerms(original))
      ? []
      : [rule.key];
  });
}
