import { formatPesos } from '../../fine-assessment/rules/fine-wording';
import {
  longDateOrNull,
  termWording,
} from '../../sanction-documents/template-formatters';
import type { TemplateValues } from '../../sanction-documents/template-variables';
import type { CaseUrls } from '../links/sanction-case-links';
import type { CaseContext } from './case-context';

/**
 * Variables del expediente que resuelve el sistema (lo fijado al abrirlo y en
 * cada acto). Las de entrada manual (concepto, acta...) las agrega cada acción.
 */
export function caseTemplateValues(
  { caseFile, assessment }: CaseContext,
  urls: CaseUrls,
): TemplateValues {
  const { terms } = caseFile;
  return {
    unitLocation: caseFile.unitLocation,
    ownerNames: caseFile.ownerNames,
    reason: caseFile.reason,
    assemblyDate: longDateOrNull(caseFile.assemblyDate),
    sanctionAmount: assessment ? formatPesos(assessment.amount) : null,
    sanctionEquivalence: assessment?.equivalence ?? null,
    sanctionBasis: assessment?.basis ?? null,
    defenseTermDays: termWording(terms.defenseTermDays),
    appealTermDays: termWording(terms.appealTermDays),
    councilResponseDays: termWording(terms.councilResponseDays),
    judicialMarginDays: termWording(terms.judicialMarginDays),
    summonsNotifiedOn: longDateOrNull(caseFile.summonsNotifiedOn),
    defenseDeadline: longDateOrNull(caseFile.defenseDeadline),
    resolutionNumber: caseFile.resolutionNumber,
    resolutionIssuedOn: longDateOrNull(caseFile.resolutionIssuedOn),
    appealDeadline: longDateOrNull(caseFile.appealDeadline),
    judicialDeadline: longDateOrNull(caseFile.judicialDeadline),
    accountingChargeOn: longDateOrNull(caseFile.accountingChargeOn),
    appealFiledOn: longDateOrNull(caseFile.appealFiledOn),
    appealOutcome: caseFile.appealOutcome,
    accountingVoucher: caseFile.accountingVoucher,
    ...urls,
  };
}
