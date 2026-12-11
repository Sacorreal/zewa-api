import type { FineAssessment } from '../fine-assessment/entities/fine-assessment.entity';
import { MeasureExecution } from '../fine-assessment/rules/fine-rule';

/**
 * Cómo se ejecuta una sanción en firme (FLUJO PSC, paso 5.7): la multa se
 * carga en contabilidad; la medida con duración la aplica la administración
 * entre dos fechas; la de ejecución inmediata se cumple con la firmeza.
 */
export enum SanctionEnforcement {
  AccountingCharge = 'ACCOUNTING_CHARGE',
  MeasureWithDuration = 'MEASURE_WITH_DURATION',
  MeasureImmediate = 'MEASURE_IMMEDIATE',
}

const BY_EXECUTION: Readonly<Record<MeasureExecution, SanctionEnforcement>> = {
  [MeasureExecution.WithDuration]: SanctionEnforcement.MeasureWithDuration,
  [MeasureExecution.Immediate]: SanctionEnforcement.MeasureImmediate,
};

/** Sin medida fijada (multa, o IPA), la sanción sigue el camino contable. */
export const enforcementOf = (
  assessment: Pick<FineAssessment, 'measure'> | null,
): SanctionEnforcement =>
  assessment?.measure
    ? BY_EXECUTION[assessment.measure.execution]
    : SanctionEnforcement.AccountingCharge;
