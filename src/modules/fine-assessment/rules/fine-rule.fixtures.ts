import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type {
  FineFacts,
  FinePrecedent,
  FineReferences,
} from './fine-calculator';
import {
  ConciliationRequirement,
  FineBase,
  MeasureExecution,
  NO_CONCILIATION_CONDITIONS,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
  RecidivismScope,
  RecidivismSubject,
  type FineRule,
} from './fine-rule';

export const citationFixture = {
  documentLabel: 'D1',
  documentId: '00000000-0000-4000-8000-000000000001',
  documentName: 'Manual de convivencia',
  article: '32',
  numeral: '4',
  page: null,
  excerpt: 'La inasistencia se sanciona con una cuota.',
};

/** Regla IPA: 1 cuota; reincidencia en 24 meses, 2 cuotas. */
export const ipaRule = (overrides: Partial<FineRule> = {}): FineRule => ({
  key: 'ipa',
  processType: SanctionProcessType.AssemblyParticipation,
  conduct: null,
  sanctionKind: FineSanctionKind.Pecuniary,
  base: FineBase.MonthlyFee,
  steps: [
    { fromOccurrence: 1, value: 1, unit: FineUnit.Installments },
    { fromOccurrence: 2, value: 2, unit: FineUnit.Installments },
  ],
  recidivism: {
    windowMonths: 24,
    subject: RecidivismSubject.Unit,
    scope: RecidivismScope.SameProcessType,
  },
  modifiers: [],
  cap: null,
  rounding: null,
  basis: null,
  citations: [citationFixture],
  conciliation: null,
  origin: FineRuleOrigin.Agent,
  ...overrides,
});

/**
 * Conducta PSC del ejemplo del requerimiento: 1.ª amonestación escrita;
 * 2.ª 100 % de la cuota; 3.ª o más 150 %. Reincidencia de la unidad en 12
 * meses; no exige conciliación.
 */
export const pscRule = (overrides: Partial<FineRule> = {}): FineRule => ({
  key: 'ruido',
  processType: SanctionProcessType.Coexistence,
  conduct: { name: 'Ruido excesivo', description: 'Ruido que perturba.' },
  sanctionKind: FineSanctionKind.Pecuniary,
  base: FineBase.MonthlyFee,
  steps: [
    {
      fromOccurrence: 1,
      measure: {
        description: 'amonestación escrita',
        execution: MeasureExecution.Immediate,
      },
    },
    { fromOccurrence: 2, value: 100, unit: FineUnit.Percent },
    { fromOccurrence: 3, value: 150, unit: FineUnit.Percent },
  ],
  recidivism: {
    windowMonths: 12,
    subject: RecidivismSubject.Unit,
    scope: RecidivismScope.SameConduct,
  },
  modifiers: [],
  cap: null,
  rounding: null,
  basis: null,
  citations: [citationFixture],
  conciliation: {
    requirement: ConciliationRequirement.NotRequired,
    conditions: NO_CONCILIATION_CONDITIONS,
    citations: [],
  },
  origin: FineRuleOrigin.Agent,
  ...overrides,
});

export const precedent = (
  overrides: Partial<FinePrecedent> = {},
): FinePrecedent => ({
  processId: 'p-anterior',
  code: 'CRL-IPA-T3101-2026-4',
  type: SanctionProcessType.AssemblyParticipation,
  conductKey: null,
  occurredOn: '2026-03-15',
  propertyId: 'unidad-1',
  ownerIds: ['propietario-1'],
  respondentIds: ['propietario-1'],
  ...overrides,
});

export const facts = (overrides: Partial<FineFacts> = {}): FineFacts => ({
  processType: SanctionProcessType.AssemblyParticipation,
  conductKey: null,
  occurredOn: '2027-01-20',
  propertyId: 'unidad-1',
  ownerIds: ['propietario-1'],
  respondentIds: ['propietario-1'],
  monthlyFee: 350_000,
  precedents: [],
  successiveAmounts: [],
  modifierKeys: [],
  ...overrides,
});

/** Valores de referencia del año de la imposición; sin SMMLV registrado por defecto. */
export const references = (
  overrides: Partial<FineReferences> = {},
): FineReferences => ({
  year: 2027,
  minimumWage: null,
  ...overrides,
});
