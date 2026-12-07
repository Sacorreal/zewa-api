import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { FineFacts, FinePrecedent } from './fine-calculator';
import {
  FineBase,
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
  nonPecuniaryMeasure: null,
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
  ...overrides,
});

export const facts = (overrides: Partial<FineFacts> = {}): FineFacts => ({
  processType: SanctionProcessType.AssemblyParticipation,
  conductKey: null,
  occurredOn: '2027-01-20',
  propertyId: 'unidad-1',
  ownerIds: ['propietario-1'],
  monthlyFee: 350_000,
  precedents: [],
  successiveAmounts: [],
  modifierKeys: [],
  ...overrides,
});
