import type { CaseTrailView } from './case-trail';
import type { DefenseDecisionView } from '../../defense-analysis/defense-analysis.views';
import type { FineAssessment } from '../../fine-assessment/entities/fine-assessment.entity';
import type {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../../sanction-processes/entities/sanction-process.entity';
import type { FlowAction } from '../../sanction-processes/sanction-process-transitions';
import type { CaseTerms } from '../../sanction-settings/sanction-schedule';
import type { CaseTimer } from '../case-deadlines';
import type { SanctionAttachmentOrigin } from '../entities/sanction-attachment.entity';
import type { CaseOwner } from '../entities/sanction-case-file.entity';
import type { SanctionDocumentKind } from '../entities/sanction-document.entity';
import type { JudicialRulingOutcome } from '../entities/sanction-judicial-ruling.entity';
import type {
  SanctionDeliveryStatus,
  SanctionRecipientRole,
} from '../entities/sanction-notification.entity';
import type { PhysicalNoticeMethod } from '../entities/sanction-physical-notice.entity';
import type { RespondentCapacity } from '../respondent-capacity';
import type { SanctionEnforcement } from '../sanction-enforcement';
import type {
  SanctionSubmissionChannel,
  SanctionSubmissionKind,
} from '../entities/sanction-submission.entity';
import type { CouncilDecisionRules } from '../flow/sanction-flow-policy';

export interface CaseFileView {
  url: string;
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: Date;
}

export interface CaseAttachmentView extends CaseFileView {
  origin: SanctionAttachmentOrigin;
}

export interface CaseDeliveryView {
  id: string;
  message: string;
  recipientRole: SanctionRecipientRole;
  recipientName: string;
  recipientEmail: string;
  status: SanctionDeliveryStatus;
  failureReason: string | null;
  deliveredAt: Date | null;
  createdAt: Date;
}

export interface CaseDocumentView {
  id: string;
  kind: SanctionDocumentKind;
  title: string;
  fileName: string;
  issuedOn: string;
  url: string;
  createdAt: Date;
  deliveries: CaseDeliveryView[];
  physicalNotices: {
    id: string;
    notifiedOn: string;
    method: PhysicalNoticeMethod;
    receivedBy: string | null;
    attachmentId: string;
  }[];
  /** Fecha en que quedó notificado (primer correo entregado o notificación física). */
  notifiedOn: string | null;
}

/** Expediente completo para la administración, el Consejo y el contador. */
export interface CaseDetailView extends CaseTrailView {
  process: {
    id: string;
    code: string;
    type: SanctionProcessType;
    status: SanctionProcessStatus;
    propertyId: string;
    createdAt: Date;
  };
  caseFile: {
    reason: string;
    ownerNames: string;
    owners: CaseOwner[];
    /** Responsables del proceso (en IPA, los propietarios). */
    respondents: CaseOwner[];
    respondentCapacity: RespondentCapacity;
    unitLocation: string;
    assemblyId: string | null;
    assemblyDate: string | null;
    terms: CaseTerms;
    summonsNotifiedOn: string | null;
    defenseDeadline: string | null;
    councilDefenseResponseDeadline: string | null;
    resolutionNumber: string | null;
    resolutionIssuedOn: string | null;
    resolutionNotifiedOn: string | null;
    appealDeadline: string | null;
    judicialDeadline: string | null;
    accountingChargeOn: string | null;
    appealFiledOn: string | null;
    councilResponseDeadline: string | null;
    appealOutcome: string | null;
    accountingVoucher: string | null;
    measureStartsOn: string | null;
    measureEndsOn: string | null;
    measureRecordedByName: string | null;
  };
  /** Cómo se ejecuta la sanción en firme: cargue contable o medida (con duración o inmediata). */
  enforcement: SanctionEnforcement;
  /** Sanción fijada: multa (`amount`, `equivalence`) o medida no pecuniaria (`measure`). */
  assessment: Pick<
    FineAssessment,
    | 'sanctionKind'
    | 'amount'
    | 'equivalence'
    | 'measure'
    | 'basis'
    | 'breakdown'
  > | null;
  timer: CaseTimer | null;
  /** Acciones de personas que el flujo admite en el estado actual. */
  availableActions: FlowAction[];
  documents: CaseDocumentView[];
  submissions: {
    kind: SanctionSubmissionKind;
    statement: string;
    channel: SanctionSubmissionChannel;
    /** Fecha de presentación o de radicación en físico. */
    filedOn: string;
    /** Quién registró el escrito físico. */
    recordedByName: string | null;
    supportAttachmentId: string | null;
    submittedAt: Date;
  }[];
  /** Escrito que la administración puede registrar en físico ahora (CA-19), o `null`. */
  physicalSubmission: {
    kind: SanctionSubmissionKind;
    deadline: string;
    notifiedOn: string | null;
  } | null;
  /** Reglas de la decisión del Consejo del tipo de proceso. */
  councilRules: CouncilDecisionRules;
  attachments: CaseAttachmentView[];
  decisions: DefenseDecisionView[];
  judicialRuling: {
    outcome: JudicialRulingOutcome;
    attachmentId: string;
    createdAt: Date;
  } | null;
}
