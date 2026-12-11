import type { FineAssessment } from '../../fine-assessment/entities/fine-assessment.entity';
import { formatPesos } from '../../fine-assessment/rules/fine-wording';
import {
  measureFulfillmentOf,
  type SanctionOutcome,
  sanctionClassValues,
} from '../../sanction-documents/sanction-class-values';
import {
  joinNames,
  longDateOrNull,
  termWording,
} from '../../sanction-documents/template-formatters';
import type { TemplateValues } from '../../sanction-documents/template-variables';
import type { CaseUrls } from '../links/sanction-case-links';
import { describeRespondentCapacity } from '../respondent-capacity';
import type { CaseContext } from './case-context';

/** Sanción fijada en el expediente: la multa en pesos o la medida no pecuniaria. */
export function sanctionOutcomeOf(
  assessment: Pick<FineAssessment, 'amount' | 'equivalence' | 'measure'> | null,
): SanctionOutcome | null {
  if (!assessment) return null;
  if (assessment.measure) {
    return { kind: 'NON_PECUNIARY', measure: assessment.measure };
  }
  return assessment.amount !== null && assessment.equivalence !== null
    ? {
        kind: 'PECUNIARY',
        amount: assessment.amount,
        equivalence: assessment.equivalence,
      }
    : null;
}

/** [NOMBRE RESPONSABLE] y [CALIDAD RESPONSABLE] fijados en el expediente. */
export function respondentValues({
  caseFile,
}: Pick<CaseContext, 'caseFile'>): TemplateValues {
  const names = caseFile.respondents.map(({ name }) => name);
  return {
    respondentNames: joinNames(names),
    respondentCapacity: describeRespondentCapacity({
      capacity: caseFile.respondentCapacity,
      names,
    }),
  };
}

/**
 * Variables del expediente que resuelve el sistema (lo fijado al abrirlo y en
 * cada acto). Las de entrada manual (concepto, acta...) las agrega cada acción.
 */
export function caseTemplateValues(
  { caseFile, assessment }: CaseContext,
  urls: CaseUrls,
): TemplateValues {
  const { terms } = caseFile;
  const outcome = sanctionOutcomeOf(assessment);
  return {
    unitLocation: caseFile.unitLocation,
    ownerNames: caseFile.ownerNames,
    ...respondentValues({ caseFile }),
    reason: caseFile.reason,
    assemblyDate: longDateOrNull(caseFile.assemblyDate),
    sanctionAmount:
      assessment?.amount != null ? formatPesos(assessment.amount) : null,
    sanctionEquivalence: assessment?.equivalence ?? null,
    sanctionBasis: assessment?.basis ?? null,
    conduct: assessment?.conduct ?? null,
    ...sanctionClassValues(outcome, caseFile.accountingChargeOn),
    measureStartsOn: longDateOrNull(caseFile.measureStartsOn),
    measureEndsOn: longDateOrNull(caseFile.measureEndsOn),
    measureFulfillment: measureFulfillmentOf(outcome, caseFile),
    defenseTermDays: termWording(terms.defenseTermDays),
    appealTermDays: termWording(terms.appealTermDays),
    councilResponseDays: termWording(terms.councilResponseDays),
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
