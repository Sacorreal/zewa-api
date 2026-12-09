import {
  discardedCitationNotice,
  type LabeledSource,
  SourceRole,
  type VerifiedCitation,
  verifyCitations,
} from '../../ai-context/agent-kit/labeled-sources';
import type { NormativeCitation } from '../../ai-context/agent-kit/structured-output';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { ConciliationRequirement } from '../rules/fine-rule';
import type { FineScheduleScope } from '../rules/fine-rule-set';
import { modifierKindWording } from '../rules/fine-wording';
import type {
  FineScheduleProposalOutput,
  ProposalFinding,
  ProposedConciliation,
  ProposedFineRule,
  VerifiedProposedRule,
  VerifiedScheduleProposal,
} from './fine-schedule-proposal';

const KEY_PATTERN = /[^a-z0-9]+/g;

/** Clave estable y legible: minúsculas, números y guiones. */
export const normalizeRuleKey = (key: string): string =>
  key
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(KEY_PATTERN, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'regla';

const uniqueKey = (key: string, taken: Set<string>): string => {
  let candidate = key;
  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `${key}-${suffix}`;
  }
  taken.add(candidate);
  return candidate;
};

/**
 * Reglas que no se dejan al criterio del modelo:
 * - Solo valen las citas a documentos normativos que recibió.
 * - Un agravante o atenuante sin cita se descarta: no puede inventarse.
 * - Una regla sin ninguna cita válida queda marcada sin verificar.
 * - La exigencia de conciliación previa solo existe en PSC; una exigencia sin
 *   cita válida no puede confirmarse como propuesta del agente.
 * - En la tabla de una asamblea solo cabe la regla IPA que fija esa asamblea
 *   (con cita a sus documentos): nunca la de otra reunión ni la del conjunto.
 */
export function verifyScheduleProposal(
  output: FineScheduleProposalOutput,
  sources: readonly LabeledSource[],
  scope: FineScheduleScope,
): VerifiedScheduleProposal {
  const notices: string[] = [];
  const adjustments: string[] = [];
  const check = (
    citations: readonly NormativeCitation[],
  ): VerifiedCitation[] => {
    const result = verifyCitations(citations, sources);
    notices.push(...result.discarded.map(discardedCitationNotice));
    return result.citations;
  };
  const checkFinding = (
    finding: ProposalFinding,
  ): ProposalFinding<VerifiedCitation> => ({
    ...finding,
    citations: check(finding.citations),
  });

  const taken = new Set<string>();
  const rules: VerifiedProposedRule[] = [];
  for (const rule of output.rules) {
    const key = uniqueKey(normalizeRuleKey(rule.key), taken);
    if (key !== rule.key) {
      adjustments.push(`La clave «${rule.key}» se normalizó como «${key}».`);
    }
    const citations = check(rule.citations);
    const modifiers = rule.modifiers.flatMap((modifier) => {
      const modifierCitations = check(modifier.citations);
      if (!modifierCitations.length) {
        adjustments.push(
          `Se descartó el ${modifierKindWording(modifier.kind)} «${modifier.label}» de la regla «${key}»: no tiene cita válida a los documentos.`,
        );
        return [];
      }
      return [
        {
          ...modifier,
          key: normalizeRuleKey(modifier.key),
          citations: modifierCitations,
        },
      ];
    });

    if (scope === 'ASSEMBLY') {
      if (rule.processType !== SanctionProcessType.AssemblyParticipation) {
        adjustments.push(
          `Se descartó la regla «${key}»: la tabla de una asamblea solo admite la regla IPA.`,
        );
        continue;
      }
      const fromAssembly = citations.some(
        ({ documentLabel }) =>
          sources.find((source) => source.label === documentLabel)?.role ===
          SourceRole.Assembly,
      );
      if (!fromAssembly) {
        adjustments.push(
          `Se descartó la regla «${key}»: no cita los documentos de esta asamblea, así que no es una regla propia de la reunión.`,
        );
        continue;
      }
    }

    const verified = citations.length > 0;
    if (!verified) {
      notices.push(
        `La regla «${key}» no tiene ninguna cita válida: no puede confirmarse como propuesta del agente.`,
      );
    }
    const conciliation = verifyConciliation(rule, key, check, {
      notices,
      adjustments,
    });
    rules.push({ ...rule, key, citations, modifiers, conciliation, verified });
  }

  return {
    summary: output.summary,
    rules,
    gaps: output.gaps,
    ambiguities: output.ambiguities.map(checkFinding),
    conflicts: output.conflicts.map(checkFinding),
    notices,
    adjustments,
  };
}

function verifyConciliation(
  rule: ProposedFineRule,
  key: string,
  check: (citations: readonly NormativeCitation[]) => VerifiedCitation[],
  report: { notices: string[]; adjustments: string[] },
): ProposedConciliation<VerifiedCitation> {
  const proposed = rule.conciliation;
  if (rule.processType !== SanctionProcessType.Coexistence) {
    if (proposed.requirement !== null) {
      report.adjustments.push(
        `Se quitó la exigencia de conciliación de la regla «${key}»: solo aplica a conductas de convivencia.`,
      );
    }
    return {
      requirement: null,
      onlyWithAffectedParty: false,
      upToOccurrence: null,
      citations: [],
    };
  }
  const citations = check(proposed.citations);
  if (
    proposed.requirement === ConciliationRequirement.Required &&
    !citations.length
  ) {
    report.notices.push(
      `La regla «${key}» exige la conciliación previa sin cita válida: no puede confirmarse así como propuesta del agente.`,
    );
  }
  return { ...proposed, citations };
}
