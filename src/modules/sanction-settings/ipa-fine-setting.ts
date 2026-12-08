import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';
import {
  FineBase,
  type FineRule,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
} from '../fine-assessment/rules/fine-rule';

/**
 * Constante del valor de la sanción IPA ([EQUIVALENCIA SANCION]): número de
 * cuotas de expensa común o porcentaje de la cuota. Es la regla IPA base y de
 * respaldo cuando el conjunto no tiene tabla de tasación confirmada.
 */
export type IpaFineUnit = FineUnit.Installments | FineUnit.Percent;

export const IPA_FINE_UNITS: readonly IpaFineUnit[] = [
  FineUnit.Installments,
  FineUnit.Percent,
];

export interface IpaFineSettingValues {
  unit: IpaFineUnit;
  value: number;
  /** Documento, artículo y numeral que la establece ([FUNDAMENTO TASACION]). */
  basis: string;
}

export const IPA_FINE_LIMITS = {
  installments: { min: 1, max: 2 },
  percent: { min: 1, max: 200 },
  basis: 500,
} as const;

export const IPA_FALLBACK_RULE_KEY = 'ipa-base';

/** Mensaje del primer problema de la constante, o `null` si es válida. */
export function ipaFineSettingError({
  unit,
  value,
  basis,
}: IpaFineSettingValues): string | null {
  if (!basis.trim()) {
    return 'Registra el fundamento: documento, artículo y numeral del reglamento que establece el valor.';
  }
  const { min, max } =
    unit === FineUnit.Installments
      ? IPA_FINE_LIMITS.installments
      : IPA_FINE_LIMITS.percent;
  if (!Number.isInteger(value) || value < min || value > max) {
    return unit === FineUnit.Installments
      ? `El número de cuotas debe ser un entero entre ${min} y ${max}.`
      : `El porcentaje debe ser un entero entre ${min} % y ${max} %.`;
  }
  return null;
}

/**
 * La constante como regla de tasación: una sola tarifa (sin reincidencia)
 * sobre la cuota de la unidad, con el fundamento que registró el
 * administrador. El tope de la Ley 675 lo aplica siempre el calculador.
 */
export const ipaFallbackRule = ({
  unit,
  value,
  basis,
}: IpaFineSettingValues): FineRule => ({
  key: IPA_FALLBACK_RULE_KEY,
  processType: SanctionProcessType.AssemblyParticipation,
  conduct: null,
  sanctionKind: FineSanctionKind.Pecuniary,
  nonPecuniaryMeasure: null,
  base: FineBase.MonthlyFee,
  steps: [{ fromOccurrence: 1, value, unit }],
  recidivism: null,
  modifiers: [],
  cap: null,
  rounding: null,
  basis: basis.trim(),
  citations: [],
  origin: FineRuleOrigin.Administrator,
});
