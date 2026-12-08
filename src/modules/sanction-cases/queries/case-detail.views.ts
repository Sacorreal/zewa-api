import type { AuditValues } from '../../audit/entities/audit-log.entity';
import type { DefenseDecisionView } from '../../defense-analysis/defense-analysis.views';
import type { FineBreakdown } from '../../fine-assessment/rules/fine-calculator';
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
import type { SanctionSubmissionKind } from '../entities/sanction-submission.entity';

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
export interface CaseDetailView {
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
  };
  assessment: {
    amount: number;
    equivalence: string;
    basis: string;
    breakdown: FineBreakdown;
  } | null;
  timer: CaseTimer | null;
  /** Acciones de personas que el flujo admite en el estado actual. */
  availableActions: FlowAction[];
  documents: CaseDocumentView[];
  submissions: {
    kind: SanctionSubmissionKind;
    statement: string;
    submittedAt: Date;
  }[];
  attachments: CaseAttachmentView[];
  decisions: DefenseDecisionView[];
  judicialRuling: {
    outcome: JudicialRulingOutcome;
    attachmentId: string;
    createdAt: Date;
  } | null;
  history: {
    fromStatus: SanctionProcessStatus;
    toStatus: SanctionProcessStatus;
    action: string;
    actorUserId: string | null;
    reason: string | null;
    createdAt: Date;
  }[];
  audit: {
    id: string;
    action: string;
    actorUserId: string | null;
    previousValues: AuditValues | null;
    newValues: AuditValues | null;
    createdAt: Date;
  }[];
}
