import type { RespondentCapacity } from '../respondent-capacity';
import type { SanctionOutcome } from '../../sanction-documents/sanction-class-values';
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

/** Consulta pública del expediente (responsables y apoderados, sin login). */
export interface PublicCaseView {
  tenant: { name: string; logoUrl: string | null };
  processCode: string;
  type: SanctionProcessType;
  unitLocation: string;
  ownerNames: string;
  /** Responsables del proceso (en IPA, los propietarios; en PSC, quien reside). */
  respondentNames: string;
  respondentCapacity: RespondentCapacity;
  reason: string;
  status: SanctionProcessStatus;
  /** Sanción fijada: la multa o la medida no pecuniaria. */
  sanction: SanctionOutcome | null;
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
  /** Pruebas de la administración (FLUJO PSC: el derecho de contradicción exige conocerlas). */
  evidence: { label: string; fileName: string; url: string }[];
  defenseForm: PublicFormView;
  appealForm: PublicFormView;
}
