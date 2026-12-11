import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EventBusService } from '../../../shared/events';
import { todayInColombia } from '../../../utils/colombia-date';
import type { AuditActor } from '../../audit/audit-actor';
import { SanctionProcessStatus as S } from '../../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction as A } from '../../sanction-processes/sanction-process-transitions';
import { CaseActs } from '../acts/case-acts';
import { CaseRecipients } from '../case-recipients';
import { CaseUnitOfWork } from '../case-unit-of-work';
import type {
  MarkPaidDto,
  MeasureApplicationDto,
  PhysicalNoticeDto,
  PhysicalSubmissionDto,
  ReserveAttachmentDto,
} from '../dto/sanction-case.dto';
import { SanctionAttachmentOrigin } from '../entities/sanction-attachment.entity';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../entities/sanction-document.entity';
import { SanctionPhysicalNotice } from '../entities/sanction-physical-notice.entity';
import { loadCase, updateCaseFile } from '../flow/case-context';
import {
  type AttachmentTarget,
  SanctionAttachments,
} from '../sanction-attachments.service';
import { SanctionCaseLifecycle } from '../sanction-case-lifecycle';
import { wasAlreadyNotified } from '../sanction-case-notices';
import { SanctionMessageKind } from '../sanction-message-kind';
import { CaseSubmissions, SUBMISSION_STAGES } from '../case-submissions';
import { SanctionSubmissionKind } from '../entities/sanction-submission.entity';
import { type CaseActionResult, resultOf } from './case-action-rules';
import {
  describeMeasurePeriod,
  measurePeriodError,
} from '../measure-application';
import { enforcementOf, SanctionEnforcement } from '../sanction-enforcement';

/** Estados en que el Consejo puede adjuntar soportes de su decisión. */
const COUNCIL_SUPPORT_STATUSES: readonly S[] = [
  S.DefenseReview,
  S.AwaitingResolution,
  S.AppealReview,
];

/** Estados en que se cargan documentos del proceso judicial. */
const JUDICIAL_STATUSES: readonly S[] = [
  S.JudicialInquiry,
  S.JudicialSuspended,
];

/** Quién puede subir cada origen desde la zona del conjunto y cuándo. */
export const TENANT_ATTACHMENT_ORIGINS = {
  [SanctionAttachmentOrigin.CouncilSupport]: COUNCIL_SUPPORT_STATUSES,
  [SanctionAttachmentOrigin.Judicial]: JUDICIAL_STATUSES,
  [SanctionAttachmentOrigin.PhysicalNotice]: null,
  // Soporte escaneado y pruebas de un escrito radicado en físico (CA-19).
  [SanctionAttachmentOrigin.Defense]:
    SUBMISSION_STAGES[SanctionSubmissionKind.Defense].physicalStatuses,
  [SanctionAttachmentOrigin.Appeal]:
    SUBMISSION_STAGES[SanctionSubmissionKind.Appeal].physicalStatuses,
} as const satisfies Partial<
  Record<SanctionAttachmentOrigin, readonly S[] | null>
>;

export type TenantAttachmentOrigin = keyof typeof TENANT_ATTACHMENT_ORIGINS;

/**
 * Acciones de la administración y del contador (IPA y PSC): notificación
 * física, cargue contable, pago y archivos del expediente.
 */
@Injectable()
export class OfficeCaseActions {
  constructor(
    private readonly dataSource: DataSource,
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly acts: CaseActs,
    private readonly recipients: CaseRecipients,
    private readonly attachments: SanctionAttachments,
    private readonly submissions: CaseSubmissions,
    private readonly eventBus: EventBusService,
  ) {}

  /**
   * Paso 5.6 (CA-19, también IPA): la administración registra en nombre del
   * investigado los descargos o el recurso radicados en físico dentro del
   * plazo, con el soporte escaneado. Desde ahí siguen el mismo trámite que
   * los enviados por el formulario.
   */
  recordPhysicalSubmission(
    tenantId: string,
    processId: string,
    dto: PhysicalSubmissionDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        await this.submissions.assertPhysicalAllowed(
          work.manager,
          context,
          dto.kind,
          dto.filedOn,
        );
        await this.submissions.record(work, context, {
          kind: dto.kind,
          statement: dto.statement,
          filedOn: dto.filedOn,
          physical: { actor, supportAttachmentId: dto.supportAttachmentId },
        });
        return resultOf(context);
      },
    );
  }

  /** Paso 3.5.4: la administración registra el cargue (desde la orden). */
  markCharged(
    tenantId: string,
    processId: string,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        const chargeOn = context.caseFile.accountingChargeOn;
        if (chargeOn && todayInColombia() < chargeOn) {
          throw new ConflictException(
            'El cargue contable solo se habilita desde la fecha de cargue.',
          );
        }
        await this.lifecycle.transition(
          work.manager,
          context.process,
          A.AccountingCharged,
          actor,
        );
        return resultOf(context);
      },
    );
  }

  /**
   * Paso 5.7: la administración registra las fechas de una medida con
   * duración en firme; se comunican al sancionado y el expediente queda en
   * MEDIDA EN APLICACIÓN hasta que el temporizador lo cierre.
   */
  recordMeasureApplication(
    tenantId: string,
    processId: string,
    period: MeasureApplicationDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        if (
          enforcementOf(context.assessment) !==
          SanctionEnforcement.MeasureWithDuration
        ) {
          throw new ConflictException(
            'La sanción de este expediente no es una medida con duración.',
          );
        }
        const error = measurePeriodError(period, {
          judicialDeadline: context.caseFile.judicialDeadline,
          today: todayInColombia(),
        });
        if (error) throw new BadRequestException(error);
        await this.lifecycle.transition(
          work.manager,
          context.process,
          A.MeasureApplicationRecorded,
          actor,
          describeMeasurePeriod(period),
        );
        await updateCaseFile(work.manager, context, {
          measureStartsOn: period.startsOn,
          measureEndsOn: period.endsOn,
          measureRecordedById: actor.actorUserId,
        });
        await this.acts.notifyMeasureApplication(work, context);
        return resultOf(context);
      },
    );
  }

  /** El contador deja la sanción pendiente de pago tras el cargue. */
  markPaymentPending(
    tenantId: string,
    processId: string,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        await this.lifecycle.transition(
          work.manager,
          context.process,
          A.PaymentPending,
          actor,
        );
        return resultOf(context);
      },
    );
  }

  /** El contador registra el pago con su soporte y se cierra el expediente. */
  markPaid(
    tenantId: string,
    processId: string,
    { accountingVoucher }: MarkPaidDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        await this.lifecycle.transition(
          work.manager,
          context.process,
          A.PaymentReceived,
          actor,
        );
        await updateCaseFile(work.manager, context, { accountingVoucher });
        const closure = await this.acts.issue(
          work,
          context,
          SanctionDocumentKind.ClosurePaid,
        );
        await this.acts.notifyDocument(
          work,
          context,
          closure,
          SanctionMessageKind.Closure,
        );
        await this.acts.notifyStaff(
          work,
          context,
          await this.recipients.staffOf(work.manager, tenantId),
          SanctionMessageKind.Closure,
          {
            subject: `Expediente ${context.process.code}: sanción pagada`,
            title: 'Cierre por pago',
            paragraphs: [
              'Se registró el pago de la sanción y se cerró el expediente.',
            ],
            fields: [['Soporte contable', accountingVoucher]],
          },
          closure,
        );
        return resultOf(context);
      },
    );
  }

  /**
   * Notificación física de un acto. Si ningún correo había llegado a un
   * destinatario principal, su fecha es la de notificación del acto.
   */
  recordPhysicalNotice(
    tenantId: string,
    processId: string,
    documentId: string,
    dto: PhysicalNoticeDto,
    actor: AuditActor,
  ): Promise<void> {
    if (dto.notifiedOn > todayInColombia()) {
      throw new BadRequestException(
        'La fecha de la notificación física no puede ser futura.',
      );
    }
    return this.unitOfWork.onCase(tenantId, processId, async (work) => {
      const document = await work.manager
        .getRepository(SanctionDocument)
        .findOneBy({ id: documentId, tenantId, sanctionProcessId: processId });
      if (!document) throw new NotFoundException('Documento no encontrado.');
      if (dto.notifiedOn < document.issuedOn) {
        throw new BadRequestException(
          'La notificación no puede ser anterior a la expedición del documento.',
        );
      }
      const support = await this.attachments.requireUploaded(
        work.manager,
        {
          tenantId,
          processId,
          origin: SanctionAttachmentOrigin.PhysicalNotice,
        },
        dto.attachmentId,
      );
      const first = !(await wasAlreadyNotified(work.manager, document, null));
      await work.manager.getRepository(SanctionPhysicalNotice).insert({
        tenantId,
        sanctionProcessId: processId,
        documentId,
        notifiedOn: dto.notifiedOn,
        method: dto.method,
        receivedBy: dto.receivedBy ?? null,
        attachmentId: support.id,
        recordedById: actor.actorUserId,
      });
      if (first) {
        work.afterCommit(() =>
          this.eventBus.emitAndWait('sanction-document.notified', {
            tenantId,
            processId,
            documentId,
            notifiedOn: dto.notifiedOn,
          }),
        );
      }
    });
  }

  /** Reserva la subida de un soporte del Consejo, judicial, de notificación física o de un escrito físico. */
  async reserveAttachment(
    tenantId: string,
    processId: string,
    origin: TenantAttachmentOrigin,
    dto: ReserveAttachmentDto,
    actor: AuditActor,
  ): Promise<AttachmentTarget> {
    const context = await loadCase(
      this.dataSource.manager,
      tenantId,
      processId,
    );
    const allowed: readonly S[] | null = TENANT_ATTACHMENT_ORIGINS[origin];
    if (allowed && !allowed.includes(context.process.status)) {
      throw new ConflictException(
        'El expediente no admite este tipo de archivo en su estado actual.',
      );
    }
    return this.attachments.reserve(
      { tenantId, processId, origin },
      dto,
      actor.actorUserId,
    );
  }
}
