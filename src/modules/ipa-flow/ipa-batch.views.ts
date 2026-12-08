import type { AssemblyType } from '../assemblies/entities/assembly.entity';
import type { FineRuleSource } from '../fine-assessment/assessment/fine-assessor';
import type { SanctionUploadStatus } from '../sanction-cases/entities/sanction-attachment.entity';
import type { IpaBatchStatus } from './entities/ipa-batch.entity';

export interface IpaAssemblyRef {
  id: string;
  code: string;
  heldOn: string;
  type: AssemblyType;
}

/** Tasación prevista de una unidad (sin LLM): valor o lo que impide tasarla. */
export type IpaItemAssessment =
  | {
      kind: 'ASSESSED';
      amount: number;
      equivalence: string;
      occurrence: number;
      precedents: string[];
      ruleSource: FineRuleSource | null;
    }
  | { kind: 'NON_PECUNIARY'; measure: string }
  | { kind: 'BLOCKED'; missing: string[] };

export interface IpaBatchItemView {
  id: string;
  propertyId: string;
  section: string | null;
  unit: string;
  unitLocation: string;
  reason: string;
  ownerNames: string[];
  evidence: { fileName: string; status: SanctionUploadStatus } | null;
  /** Borrador: la tasación prevista; confirmado: `null` (ver el expediente). */
  assessment: IpaItemAssessment | null;
  process: { id: string; code: string } | null;
}

export interface IpaBatchSummaryView {
  id: string;
  status: IpaBatchStatus;
  assembly: IpaAssemblyRef;
  itemCount: number;
  createdAt: Date;
  confirmedAt: Date | null;
}

export interface IpaBatchView extends Omit<IpaBatchSummaryView, 'itemCount'> {
  items: IpaBatchItemView[];
  /** Unidades que impiden confirmar el listado. */
  blockedCount: number;
  totalAmount: number;
}

export interface IpaEvidenceTarget {
  uploadUrl: string;
  contentType: string;
}
