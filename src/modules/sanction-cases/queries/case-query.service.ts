import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import { colombiaDateOf, todayInColombia } from '../../../utils/colombia-date';
import { DefenseAnalysisQueryService } from '../../defense-analysis/defense-analysis-query.service';
import {
  availableActions,
  SanctionProcessAction,
} from '../../sanction-processes/sanction-process-transitions';
import { caseTimer } from '../case-deadlines';
import {
  SanctionAttachment,
  SanctionUploadStatus,
} from '../entities/sanction-attachment.entity';
import { SanctionDocument } from '../entities/sanction-document.entity';
import { SanctionJudicialRuling } from '../entities/sanction-judicial-ruling.entity';
import {
  PRINCIPAL_RECIPIENTS,
  SanctionDeliveryStatus,
  SanctionNotification,
} from '../entities/sanction-notification.entity';
import { SanctionPhysicalNotice } from '../entities/sanction-physical-notice.entity';
import { SanctionSubmission } from '../entities/sanction-submission.entity';
import { physicalSubmissionStageOf } from '../case-submissions';
import { loadCase } from '../flow/case-context';
import { SanctionFlowRegistry } from '../flow/sanction-flow-policy';
import { MembershipsService } from '../../users/memberships.service';
import type { CaseDetailView, CaseDocumentView } from './case-detail.views';
import { loadCaseTrail } from './case-trail';
import { enforcementOf, SanctionEnforcement } from '../sanction-enforcement';

/** Lectura del expediente completo (todo el flujo y su trazabilidad). */
@Injectable()
export class CaseQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly decisions: DefenseAnalysisQueryService,
    private readonly memberships: MembershipsService,
    private readonly flows: SanctionFlowRegistry,
  ) {}

  async detail(tenantId: string, processId: string): Promise<CaseDetailView> {
    const manager = this.dataSource.manager;
    const context = await loadCase(manager, tenantId, processId);
    const { process, caseFile, assessment } = context;
    const where = { tenantId, sanctionProcessId: processId };
    const [
      documents,
      notifications,
      physicalNotices,
      submissions,
      attachments,
      ruling,
      trail,
      decisions,
    ] = await Promise.all([
      manager
        .getRepository(SanctionDocument)
        .find({ where, order: { createdAt: 'ASC' } }),
      manager
        .getRepository(SanctionNotification)
        .find({ where, order: { createdAt: 'ASC' } }),
      manager
        .getRepository(SanctionPhysicalNotice)
        .find({ where, order: { createdAt: 'ASC' } }),
      manager
        .getRepository(SanctionSubmission)
        .find({ where, order: { submittedAt: 'ASC' } }),
      manager.getRepository(SanctionAttachment).find({
        where: { ...where, uploadStatus: SanctionUploadStatus.Uploaded },
        order: { createdAt: 'ASC' },
      }),
      manager.getRepository(SanctionJudicialRuling).findOneBy(where),
      loadCaseTrail(manager, tenantId, processId),
      this.decisions.decisionsOf(tenantId, processId),
    ]);
    const [recorders, physicalSubmission] = await Promise.all([
      this.memberships.displayNamesOf(
        tenantId,
        [
          ...submissions.map(({ recordedById }) => recordedById),
          caseFile.measureRecordedById,
        ].flatMap((userId) => (userId ? [userId] : [])),
      ),
      physicalSubmissionStageOf(manager, context),
    ]);

    const enforcement = enforcementOf(assessment);
    const url = (key: string) =>
      this.storage.getAccessUrl(tenantId, key, 'private');

    return {
      process: {
        id: process.id,
        code: process.code,
        type: process.type,
        status: process.status,
        propertyId: process.propertyId,
        createdAt: process.createdAt,
      },
      caseFile: {
        reason: caseFile.reason,
        ownerNames: caseFile.ownerNames,
        owners: caseFile.owners,
        respondents: caseFile.respondents,
        respondentCapacity: caseFile.respondentCapacity,
        unitLocation: caseFile.unitLocation,
        assemblyId: caseFile.assemblyId,
        assemblyDate: caseFile.assemblyDate,
        terms: caseFile.terms,
        summonsNotifiedOn: caseFile.summonsNotifiedOn,
        defenseDeadline: caseFile.defenseDeadline,
        councilDefenseResponseDeadline: caseFile.councilDefenseResponseDeadline,
        resolutionNumber: caseFile.resolutionNumber,
        resolutionIssuedOn: caseFile.resolutionIssuedOn,
        resolutionNotifiedOn: caseFile.resolutionNotifiedOn,
        appealDeadline: caseFile.appealDeadline,
        judicialDeadline: caseFile.judicialDeadline,
        accountingChargeOn: caseFile.accountingChargeOn,
        appealFiledOn: caseFile.appealFiledOn,
        councilResponseDeadline: caseFile.councilResponseDeadline,
        appealOutcome: caseFile.appealOutcome,
        accountingVoucher: caseFile.accountingVoucher,
        measureStartsOn: caseFile.measureStartsOn,
        measureEndsOn: caseFile.measureEndsOn,
        measureRecordedByName: caseFile.measureRecordedById
          ? (recorders.get(caseFile.measureRecordedById) ?? null)
          : null,
      },
      enforcement,
      assessment: assessment
        ? {
            sanctionKind: assessment.sanctionKind,
            amount: assessment.amount,
            equivalence: assessment.equivalence,
            measure: assessment.measure,
            basis: assessment.basis,
            breakdown: assessment.breakdown,
          }
        : null,
      timer: caseTimer(
        process.status,
        caseFile,
        enforcement,
        todayInColombia(),
      ),
      // Registrar la medida solo procede si la sanción es una medida con duración.
      availableActions: availableActions(process.status).filter(
        (action) =>
          action !== SanctionProcessAction.MeasureApplicationRecorded ||
          enforcement === SanctionEnforcement.MeasureWithDuration,
      ),
      documents: await Promise.all(
        documents.map(async (document): Promise<CaseDocumentView> => {
          const deliveries = notifications.filter(
            ({ documentId }) => documentId === document.id,
          );
          const notices = physicalNotices.filter(
            ({ documentId }) => documentId === document.id,
          );
          return {
            id: document.id,
            kind: document.kind,
            title: document.title,
            fileName: document.fileName,
            issuedOn: document.issuedOn,
            url: await url(document.storageKey),
            createdAt: document.createdAt,
            deliveries: deliveries.map((delivery) => ({
              id: delivery.id,
              message: delivery.message,
              recipientRole: delivery.recipientRole,
              recipientName: delivery.recipientName,
              recipientEmail: delivery.recipientEmail,
              status: delivery.status,
              failureReason: delivery.failureReason,
              deliveredAt: delivery.deliveredAt,
              createdAt: delivery.createdAt,
            })),
            physicalNotices: notices.map((notice) => ({
              id: notice.id,
              notifiedOn: notice.notifiedOn,
              method: notice.method,
              receivedBy: notice.receivedBy,
              attachmentId: notice.attachmentId,
            })),
            notifiedOn: notifiedOnOf(deliveries, notices),
          };
        }),
      ),
      submissions: submissions.map((submission) => ({
        kind: submission.kind,
        statement: submission.statement,
        channel: submission.channel,
        filedOn: submission.filedOn,
        recordedByName: submission.recordedById
          ? (recorders.get(submission.recordedById) ?? null)
          : null,
        supportAttachmentId: submission.supportAttachmentId,
        submittedAt: submission.submittedAt,
      })),
      physicalSubmission,
      councilRules: this.flows.councilRulesOf(process.type),
      attachments: await Promise.all(
        attachments.map(async (attachment) => ({
          id: attachment.id,
          origin: attachment.origin,
          fileName: attachment.fileName,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          createdAt: attachment.createdAt,
          url: await url(attachment.storageKey),
        })),
      ),
      decisions,
      judicialRuling: ruling
        ? {
            outcome: ruling.outcome,
            attachmentId: ruling.attachmentId,
            createdAt: ruling.createdAt,
          }
        : null,
      ...trail,
    };
  }
}

/**
 * Fecha de notificación del acto: la primera entre la entrega de un correo a
 * un destinatario principal y la notificación física (la que lo notificó).
 */
function notifiedOnOf(
  deliveries: SanctionNotification[],
  notices: SanctionPhysicalNotice[],
): string | null {
  const dates = [
    ...deliveries
      .filter(
        ({ status, recipientRole, deliveredAt }) =>
          status === SanctionDeliveryStatus.Sent &&
          PRINCIPAL_RECIPIENTS.includes(recipientRole) &&
          deliveredAt,
      )
      .map(({ deliveredAt }) => colombiaDateOf(deliveredAt!)),
    ...notices.map(({ notifiedOn }) => notifiedOn),
  ].sort();
  return dates[0] ?? null;
}
