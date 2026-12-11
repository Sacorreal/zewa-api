import { pesosInWords } from '../fine-assessment/rules/fine-wording';
import {
  MeasureExecution,
  type NonPecuniaryMeasure,
} from '../fine-assessment/rules/fine-rule';
import { formatLongDate, formatPesos } from './template-formatters';
import type { TemplateValues } from './template-variables';

/**
 * Sanción fijada en el expediente: una multa en pesos o una medida no
 * pecuniaria (Ley 675 de 2001, art. 59).
 */
export type SanctionOutcome =
  | { kind: 'PECUNIARY'; amount: number; equivalence: string }
  | { kind: 'NON_PECUNIARY'; measure: NonPecuniaryMeasure };

type SanctionClassValues = Pick<
  TemplateValues,
  | 'sanctionAmountInWords'
  | 'nonPecuniaryMeasure'
  | 'sanctionDescription'
  | 'enforcementOrder'
  | 'enforcementNotice'
>;

const MEASURE_WORDING: Readonly<
  Record<MeasureExecution, { order: string; notice: string }>
> = {
  [MeasureExecution.WithDuration]: {
    order:
      'Instruir a la Administración para que, una vez en firme la presente resolución, aplique la medida y deje constancia en el expediente de sus fechas de inicio y de fin.',
    notice:
      'La medida se aplicará una vez la sanción quede en firme. La Administración le comunicará por este medio sus fechas de inicio y de fin.',
  },
  [MeasureExecution.Immediate]: {
    order:
      'Consignar la medida en el historial de la unidad privada. Por su naturaleza, se cumple con la firmeza de la presente resolución. La repetición de la conducta dará lugar a la sanción prevista para la siguiente ocurrencia.',
    notice:
      'La medida quedará consignada en el historial de la unidad una vez la sanción quede en firme y se tendrá en cuenta como antecedente si la conducta se repite.',
  },
};

function pecuniaryValues(
  amount: number,
  equivalence: string,
  accountingChargeOn: string | null,
): SanctionClassValues {
  const amountInWords = pesosInWords(amount);
  const chargeOn = accountingChargeOn
    ? formatLongDate(accountingChargeOn)
    : null;
  return {
    sanctionAmountInWords: amountInWords,
    nonPecuniaryMeasure: null,
    sanctionDescription: `multa pecuniaria por valor de ${formatPesos(amount)} (${amountInWords}), suma equivalente a ${equivalence}`,
    enforcementOrder: chargeOn
      ? `Instruir a la Administración para que proceda con el cobro de dicho valor en el estado de cuenta del inmueble a partir del ${chargeOn}.`
      : null,
    enforcementNotice: chargeOn
      ? `El valor de la sanción será cargado en el estado de cuenta de la unidad a partir del ${chargeOn}. Podrá pagarlo por los canales habituales (PSE, transferencia bancaria o corresponsal bancario), indicando la referencia de pago del inmueble.`
      : null,
  };
}

/**
 * Variables que dependen de la clase de sanción (FLUJO PSC, apartado 4): una
 * sola plantilla sirve para la multa, la medida con duración y la de
 * ejecución inmediata. Sin sanción fijada, o en una multa sin fecha de cargue
 * todavía, las variables quedan faltantes.
 */
export function sanctionClassValues(
  outcome: SanctionOutcome | null,
  accountingChargeOn: string | null,
): SanctionClassValues {
  if (!outcome) return {};
  if (outcome.kind === 'PECUNIARY') {
    return pecuniaryValues(
      outcome.amount,
      outcome.equivalence,
      accountingChargeOn,
    );
  }
  const { description, execution } = outcome.measure;
  return {
    sanctionAmountInWords: null,
    nonPecuniaryMeasure: description,
    sanctionDescription: description,
    enforcementOrder: MEASURE_WORDING[execution].order,
    enforcementNotice: MEASURE_WORDING[execution].notice,
  };
}

/** Fechas del expediente con las que se redacta el cumplimiento de la medida. */
export interface MeasureFulfillmentDates {
  measureStartsOn: string | null;
  measureEndsOn: string | null;
  judicialDeadline: string | null;
}

/**
 * [CUMPLIMIENTO MEDIDA] (FLUJO PSC, apartado 4): la medida con duración se
 * cumplió entre sus fechas; la de ejecución inmediata, con la firmeza de la
 * resolución. `null` si no es una medida o faltan sus fechas.
 */
export function measureFulfillmentOf(
  outcome: SanctionOutcome | null,
  dates: MeasureFulfillmentDates,
): string | null {
  if (outcome?.kind !== 'NON_PECUNIARY') return null;
  if (outcome.measure.execution === MeasureExecution.Immediate) {
    return dates.judicialDeadline
      ? `se cumplió con la notificación de la resolución, que quedó en firme al vencer, el ${formatLongDate(dates.judicialDeadline)}, el término de impugnación judicial`
      : null;
  }
  return dates.measureStartsOn && dates.measureEndsOn
    ? `se aplicó desde el ${formatLongDate(dates.measureStartsOn)} hasta el ${formatLongDate(dates.measureEndsOn)}`
    : null;
}
