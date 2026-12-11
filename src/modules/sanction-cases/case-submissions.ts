import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { todayInColombia } from '../../utils/colombia-date';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { SanctionProcessStatus as S } from '../sanction-processes/entities/sanction-process.entity';
import {
  type FlowAction,
  SanctionProcessAction as A,
} from '../sanction-processes/sanction-process-transitions';
import { formatLongDate } from '../sanction-documents/template-formatters';
import { CaseActs } from './acts/case-acts';
import { submissionOf } from './actions/case-action-rules';
import { councilAppealDeadline } from './case-deadlines';
import { CaseRecipients } from './case-recipients';
import type { CaseWork } from './case-unit-of-work';
import { SanctionAttachmentOrigin } from './entities/sanction-attachment.entity';
import {
  SanctionSubmission,
  SanctionSubmissionChannel,
  SanctionSubmissionKind,
} from './entities/sanction-submission.entity';
import { type CaseContext, updateCaseFile } from './flow/case-context';
import {
  type AttachmentScope,
  SanctionAttachments,
} from './sanction-attachments.service';
import { SanctionCaseLifecycle } from './sanction-case-lifecycle';
import { SanctionMessageKind } from './sanction-message-kind';

interface SubmissionStage {
  /** Estado en que el formulario público está abierto. */
  status: S;
  /** Estados en que la administración puede registrar el escrito físico. */
  physicalStatuses: readonly S[];
  deadlineOf: (context: CaseContext) => string | null;
  /** Notificación del acto que se contesta: la radicación no puede ser anterior. */
  notifiedOnOf: (context: CaseContext) => string | null;
  actions: Record<SanctionSubmissionChannel, FlowAction>;
  origin: SanctionAttachmentOrigin;
  label: string;
}

/** Cada escrito: su etapa, su plazo, sus acciones y el origen de sus pruebas. */
export const SUBMISSION_STAGES: Readonly<
  Record<SanctionSubmissionKind, SubmissionStage>
> = {
  [SanctionSubmissionKind.Defense]: {
    status: S.AwaitingDefense,
    physicalStatuses: [S.AwaitingDefense, S.AwaitingResolution],
    deadlineOf: ({ caseFile }) => caseFile.defenseDeadline,
    notifiedOnOf: ({ caseFile }) => caseFile.summonsNotifiedOn,
    actions: {
      [SanctionSubmissionChannel.Online]: A.DefenseSubmitted,
      [SanctionSubmissionChannel.Physical]: A.DefenseFiledPhysically,
    },
    origin: SanctionAttachmentOrigin.Defense,
    label: 'descargos',
  },
  [SanctionSubmissionKind.Appeal]: {
    status: S.AppealWindow,
    physicalStatuses: [S.AppealWindow, S.JudicialWindow],
    deadlineOf: ({ caseFile }) => caseFile.appealDeadline,
    notifiedOnOf: ({ caseFile }) => caseFile.resolutionNotifiedOn,
    actions: {
      [SanctionSubmissionChannel.Online]: A.AppealSubmitted,
      [SanctionSubmissionChannel.Physical]: A.AppealFiledPhysically,
    },
    origin: SanctionAttachmentOrigin.Appeal,
    label: 'recurso de reposición',
  },
};

export const submissionScopeOf = (
  context: CaseContext,
  kind: SanctionSubmissionKind,
): AttachmentScope => ({
  tenantId: context.process.tenantId,
  processId: context.process.id,
  origin: SUBMISSION_STAGES[kind].origin,
});

/** Etapa en que la administración puede registrar un escrito físico, o `null`. */
export async function physicalSubmissionStageOf(
  manager: EntityManager,
  context: CaseContext,
): Promise<{
  kind: SanctionSubmissionKind;
  deadline: string;
  notifiedOn: string | null;
} | null> {
  for (const kind of Object.values(SanctionSubmissionKind)) {
    const stage = SUBMISSION_STAGES[kind];
    const deadline = stage.deadlineOf(context);
    if (
      !deadline ||
      !stage.physicalStatuses.includes(context.process.status) ||
      (await submissionOf(manager, context, kind))
    ) {
      continue;
    }
    return { kind, deadline, notifiedOn: stage.notifiedOnOf(context) };
  }
  return null;
}

export interface SubmissionInput {
  kind: SanctionSubmissionKind;
  statement: string;
  /** Fecha de presentación (formulario) o de radicación (físico). */
  filedOn: string;
  /** Escrito físico: quién lo registra y su soporte escaneado. */
  physical: { actor: AuditActor; supportAttachmentId: string } | null;
}

/**
 * Registro de los descargos o del recurso, por el formulario público o
 * radicados en físico (CA-19): guarda el escrito, cierra la etapa, recalcula
 * el plazo del Consejo, audita y avisa igual en ambos canales. Quien llama
 * valida antes que la etapa admita el escrito.
 */
@Injectable()
export class CaseSubmissions {
  constructor(
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly attachments: SanctionAttachments,
    private readonly acts: CaseActs,
    private readonly recipients: CaseRecipients,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** 409 si ya hay escrito en la etapa. */
  async assertNotSubmitted(
    manager: EntityManager,
    context: CaseContext,
    kind: SanctionSubmissionKind,
  ): Promise<void> {
    if (await submissionOf(manager, context, kind)) {
      throw new ConflictException(
        `Ya se presentó el ${SUBMISSION_STAGES[kind].label} de este expediente.`,
      );
    }
  }

  /**
   * Valida un escrito físico: etapa admitida, sin escrito previo y radicado
   * entre la notificación del acto y la fecha límite, nunca en el futuro.
   */
  async assertPhysicalAllowed(
    manager: EntityManager,
    context: CaseContext,
    kind: SanctionSubmissionKind,
    filedOn: string,
  ): Promise<void> {
    const stage = SUBMISSION_STAGES[kind];
    const deadline = stage.deadlineOf(context);
    if (!deadline || !stage.physicalStatuses.includes(context.process.status)) {
      throw new ConflictException(
        `El expediente no admite registrar ${stage.label} en su estado actual.`,
      );
    }
    await this.assertNotSubmitted(manager, context, kind);
    if (filedOn > todayInColombia()) {
      throw new BadRequestException(
        'La fecha de radicación no puede ser futura.',
      );
    }
    if (filedOn > deadline) {
      throw new BadRequestException(
        `La fecha de radicación es posterior a la fecha límite (${formatLongDate(deadline)}).`,
      );
    }
    const notifiedOn = stage.notifiedOnOf(context);
    if (notifiedOn && filedOn < notifiedOn) {
      throw new BadRequestException(
        'La fecha de radicación no puede ser anterior a la notificación del acto.',
      );
    }
  }

  async record(
    work: CaseWork,
    context: CaseContext,
    input: SubmissionInput,
  ): Promise<SanctionSubmission> {
    const { tenantId, manager } = work;
    const processId = context.process.id;
    const stage = SUBMISSION_STAGES[input.kind];
    const scope = submissionScopeOf(context, input.kind);
    const channel = input.physical
      ? SanctionSubmissionChannel.Physical
      : SanctionSubmissionChannel.Online;
    const support = input.physical
      ? await this.attachments.requireUploaded(
          manager,
          scope,
          input.physical.supportAttachmentId,
        )
      : null;

    const repository = manager.getRepository(SanctionSubmission);
    const submission = await repository.save(
      repository.create({
        tenantId,
        sanctionProcessId: processId,
        kind: input.kind,
        statement: input.statement,
        channel,
        filedOn: input.filedOn,
        recordedById: input.physical?.actor.actorUserId ?? null,
        supportAttachmentId: support?.id ?? null,
      }),
    );
    const discarded = await this.attachments.discardPending(manager, scope);
    work.afterCommit(() => this.storage.removeAllQuietly(tenantId, discarded));
    await this.lifecycle.transition(
      manager,
      context.process,
      stage.actions[channel],
      input.physical?.actor ?? null,
    );
    if (input.kind === SanctionSubmissionKind.Appeal) {
      await updateCaseFile(manager, context, {
        appealFiledOn: input.filedOn,
        councilResponseDeadline: councilAppealDeadline(
          input.filedOn,
          context.caseFile.terms,
        ),
      });
    }
    await this.audit.record(
      {
        actorUserId: input.physical?.actor.actorUserId ?? null,
        tenantId,
        action: AuditAction.SanctionSubmissionReceived,
        entityType: AuditEntityType.SanctionProcess,
        entityId: processId,
        newValues: {
          kind: input.kind,
          channel,
          filedOn: input.filedOn,
          submissionId: submission.id,
        },
        meta: input.physical?.actor.meta,
      },
      manager,
    );
    await this.notifyReceived(
      work,
      context,
      input.kind,
      channel,
      input.filedOn,
    );
    return submission;
  }

  private async notifyReceived(
    work: CaseWork,
    context: CaseContext,
    kind: SanctionSubmissionKind,
    channel: SanctionSubmissionChannel,
    filedOn: string,
  ): Promise<void> {
    const { label } = SUBMISSION_STAGES[kind];
    const physical = channel === SanctionSubmissionChannel.Physical;
    const councilDeadline =
      kind === SanctionSubmissionKind.Defense
        ? context.caseFile.councilDefenseResponseDeadline
        : context.caseFile.councilResponseDeadline;
    await this.acts.notifyRespondents(
      work,
      context,
      SanctionMessageKind.SubmissionReceipt,
      {
        subject: `Constancia de recepción: ${label} del expediente ${context.process.code}`,
        title: 'Constancia de recepción',
        paragraphs: [
          physical
            ? `La administración incorporó al expediente su ${label}, radicado en físico el ${formatLongDate(filedOn)}. El Consejo de Administración los analizará y le notificará su decisión por este medio.`
            : `Recibimos su ${label} el ${formatLongDate(filedOn)}. El Consejo de Administración los analizará y le notificará su decisión por este medio.`,
        ],
      },
    );
    const staff =
      kind === SanctionSubmissionKind.Defense
        ? await this.recipients.staffOf(work.manager, work.tenantId)
        : await this.recipients.councilOf(work.manager, work.tenantId);
    await this.acts.notifyStaff(
      work,
      context,
      staff,
      SanctionMessageKind.SubmissionReceived,
      {
        subject: `Expediente ${context.process.code}: se recibió el ${label}`,
        title: `Se recibió el ${label}`,
        paragraphs: [
          physical
            ? `El investigado radicó su ${label} en físico el ${formatLongDate(filedOn)} y la administración lo registró en el expediente con su soporte escaneado.`
            : `El investigado presentó su ${label} por el formulario del expediente.`,
          'Revíselo en la plataforma y registre la decisión del Consejo con el número del acta y la fecha de la sesión.',
        ],
        fields: councilDeadline
          ? [
              [
                'Plazo del Consejo para responder',
                formatLongDate(councilDeadline),
              ],
            ]
          : [],
      },
    );
  }
}
