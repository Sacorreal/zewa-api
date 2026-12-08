import type {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../../sanction-processes/entities/sanction-process.entity';
import type { SanctionDocumentKind } from '../entities/sanction-document.entity';
import type { SanctionSubmissionKind } from '../entities/sanction-submission.entity';

export interface PublicFormView {
  kind: SanctionSubmissionKind;
  /** Abierto: en su etapa, dentro del plazo y sin escrito previo. */
  open: boolean;
  until: string | null;
  submittedAt: Date | null;
}

/** Consulta pública del expediente (propietario y apoderados, sin login). */
export interface PublicCaseView {
  tenant: { name: string; logoUrl: string | null };
  processCode: string;
  type: SanctionProcessType;
  unitLocation: string;
  ownerNames: string;
  reason: string;
  status: SanctionProcessStatus;
  sanction: { amount: number; equivalence: string } | null;
  dates: {
    summonsNotifiedOn: string | null;
    defenseDeadline: string | null;
    resolutionNumber: string | null;
    resolutionNotifiedOn: string | null;
    appealDeadline: string | null;
    judicialDeadline: string | null;
    accountingChargeOn: string | null;
  };
  /** Paso a paso: estados por los que ha pasado el expediente. */
  history: { status: SanctionProcessStatus; at: Date }[];
  documents: {
    id: string;
    kind: SanctionDocumentKind;
    title: string;
    issuedOn: string;
    url: string;
  }[];
  defenseForm: PublicFormView;
  appealForm: PublicFormView;
}
