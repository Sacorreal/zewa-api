import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import {
  generateSecureToken,
  hashToken,
} from '../../../utils/crypto/secure-token';
import { todayInColombia } from '../../../utils/colombia-date';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import type { ConciliationDecision } from '../../fine-assessment/rules/fine-conciliation';
import { CaseRecipients } from '../../sanction-cases/case-recipients';
import {
  type CaseWork,
  CaseUnitOfWork,
} from '../../sanction-cases/case-unit-of-work';
import { SanctionAttachmentOrigin } from '../../sanction-cases/entities/sanction-attachment.entity';
import {
  type SanctionDocument,
  SanctionDocumentKind,
} from '../../sanction-cases/entities/sanction-document.entity';
import { SanctionFlowRegistry } from '../../sanction-cases/flow/sanction-flow-policy';
import {
  type AttachmentScope,
  type AttachmentTarget,
  type DeclaredAttachment,
  SanctionAttachments,
} from '../../sanction-cases/sanction-attachments.service';
import { SanctionCaseDocuments } from '../../sanction-cases/sanction-case-documents';
import {
  type CaseActor,
  SanctionCaseLifecycle,
} from '../../sanction-cases/sanction-case-lifecycle';
import type { CaseRecipient } from '../../sanction-cases/sanction-case-notices';
import { SanctionMessageKind } from '../../sanction-cases/sanction-message-kind';
import {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../../sanction-processes/entities/sanction-process.entity';
import {
  type FlowAction,
  SanctionProcessAction,
} from '../../sanction-processes/sanction-process-transitions';
import { SANCTION_PROCESS_NOT_FOUND } from '../../sanction-processes/sanction-processes-query.service';
import { SanctionScheduleService } from '../../sanction-settings/sanction-schedule.service';
import type { PscIncident } from '../entities/psc-incident.entity';
import { findPscIncidentOrFail } from '../psc-incidents';
import { PscStaffNotices, StaffAudience } from '../psc-staff-notices';
import {
  CONCILIATION_LIMITS,
  CONCILIATION_OUTCOME_LABELS,
  conciliationDeadlineOf,
  ConciliationOutcome,
  hearingError,
  isConciliationDue,
  outcomeError,
  WaiverChannel,
} from './conciliation-rules';
import type {
  RecordConciliationOutcomeDto,
  ScheduleConciliationHearingDto,
} from './dto/psc-conciliation.dto';
import { PscConciliation } from './entities/psc-conciliation.entity';
import { PscConciliationWaiverLink } from './entities/psc-conciliation-waiver-link.entity';
import {
  type ConciliationCase,
  PscConciliationNotices,
} from './psc-conciliation-notices';

const NOT_IN_CONCILIATION =
  'El expediente no está en la etapa de conciliación previa.';
export const WAIVER_LINK_INVALID =
  'El enlace de renuncia no es válido, ya se usó o fue reemplazado por una nueva invitación.';
export const CONCILIATION_FINISHED =
  'La conciliación de este expediente ya terminó: no admite la renuncia.';

/** Lo que cierra la etapa sin acuerdo: el expediente vuelve a CLASIFICADO. */
interface StageEnd {
  outcome: Exclude<ConciliationOutcome, ConciliationOutcome.Agreement>;
  action: FlowAction;
  actor: CaseActor;
  record?: Partial<PscConciliation>;
}

interface LockedConciliation {
  incident: PscIncident;
  conciliation: PscConciliation;
}

/**
 * Conciliación previa ante el comité de convivencia (FLUJO PSC, paso 5.3.1):
 * la abre el sistema al confirmar la clasificación si la regla la exige, el
 * comité programa la audiencia (que envía la invitación) y registra el
 * resultado; el investigado puede renunciar por el formulario, y el
 * temporizador agota la etapa al vencer el plazo. Sin acuerdo, el expediente
 * vuelve a CLASIFICADO para fijar el valor y citar (paso 5.4).
 */
@Injectable()
export class PscConciliationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly schedules: SanctionScheduleService,
    private readonly documents: SanctionCaseDocuments,
    private readonly flows: SanctionFlowRegistry,
    private readonly notices: PscConciliationNotices,
    private readonly staffNotices: PscStaffNotices,
    private readonly recipients: CaseRecipients,
    private readonly attachments: SanctionAttachments,
    private readonly audit: AuditService,
  ) {}

  /**
   * Entrada automática en la etapa, dentro de la transacción de la
   * confirmación: el plazo corre desde hoy (CA-16). Avisa al comité para que
   * programe la audiencia o, si no tiene miembros vigentes, a la
   * administración y al Consejo (CA-23).
   */
  async open(
    work: CaseWork,
    incident: PscIncident,
    decision: ConciliationDecision,
  ): Promise<void> {
    const { manager, tenantId } = work;
    await this.lifecycle.transition(
      manager,
      incident.sanctionProcess!,
      SanctionProcessAction.ConciliationStarted,
      null,
      decision.reason,
    );
    const { committeeConciliationDays: termDays } =
      await this.schedules.scheduleOf(tenantId, manager);
    const enteredOn = todayInColombia();
    const repository = manager.getRepository(PscConciliation);
    const conciliation = await repository.save(
      repository.create({
        sanctionProcessId: incident.sanctionProcessId,
        tenantId,
        enteredOn,
        termDays,
        deadline: conciliationDeadlineOf(enteredOn, termDays),
        basis: decision.citations,
        commitments: [],
      }),
    );
    const committee = await this.recipients.committeeOf(manager, tenantId);
    if (committee.length) {
      await this.notifyPendingHearing(work, incident, conciliation, committee);
      return;
    }
    const found = await this.notices.caseOf(manager, incident, conciliation);
    await this.staffNotices.send(work, incident, {
      audience: StaffAudience.CouncilAndAdministration,
      message: SanctionMessageKind.ConciliationNoCommittee,
      subject: 'Conciliación sin comité de convivencia',
      paragraphs: [
        `El expediente entró en la etapa de conciliación previa, pero nadie tiene el rol de Comité de Convivencia vigente. Designe al comité en «Roles y responsabilidades» para que programe la audiencia. El plazo de la etapa corre igual y vence el ${found.values.conciliationDeadline}.`,
      ],
    });
  }

  /**
   * El comité programa (o reprograma una vez) la audiencia: se expide la
   * invitación y se envía con un enlace de renuncia nuevo por responsable.
   */
  async schedule(
    tenantId: string,
    processId: string,
    dto: ScheduleConciliationHearingDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const { manager } = work;
      const { incident, conciliation } = await this.lockOpen(work, processId);
      if (conciliation.scheduleCount >= CONCILIATION_LIMITS.schedulings) {
        throw new ConflictException(
          'La audiencia ya se reprogramó una vez: no admite otra reprogramación.',
        );
      }
      const error = hearingError(dto, {
        today: todayInColombia(),
        deadline: conciliation.deadline,
        schedulings: conciliation.scheduleCount,
      });
      if (error) throw new BadRequestException(error);

      const rescheduled = conciliation.scheduleCount > 0;
      Object.assign(conciliation, {
        hearingDate: dto.date,
        hearingTime: dto.time,
        hearingPlace: dto.place.trim(),
        scheduleCount: conciliation.scheduleCount + 1,
        scheduledById: actor.actorUserId,
      });
      await manager.getRepository(PscConciliation).save(conciliation);

      const found = await this.notices.caseOf(manager, incident, conciliation);
      const invitation = await this.documents.issue(work, {
        process: incident.sanctionProcess!,
        template: this.flows.templateOf(
          SanctionProcessType.Coexistence,
          SanctionDocumentKind.ConciliationInvitation,
        ),
        values: found.values,
      });
      const waiverUrls = await this.issueWaiverLinks(
        manager,
        incident,
        found.audience.principals,
      );
      await this.notices.sendInvitation(work, found, invitation, waiverUrls);
      await this.record(manager, actor, incident, {
        action: AuditAction.PscConciliationScheduled,
        newValues: {
          hearingDate: dto.date,
          hearingTime: dto.time,
          hearingPlace: conciliation.hearingPlace,
          rescheduled,
        },
      });
    });
  }

  /**
   * Resultado que registra el comité con el acta (o el escrito de renuncia):
   * con acuerdo, CONCILIADO y auto de cierre; si no, vuelve a CLASIFICADO.
   */
  async recordOutcome(
    tenantId: string,
    processId: string,
    dto: RecordConciliationOutcomeDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const { manager } = work;
      const locked = await this.lockOpen(work, processId);
      const { incident, conciliation } = locked;
      await this.attachments.requireUploaded(
        manager,
        recordScope(tenantId, processId),
        dto.recordAttachmentId,
      );
      const commitments = (dto.commitments ?? [])
        .map((item) => item.trim())
        .filter(Boolean);
      const error = outcomeError(
        { ...dto, commitments },
        conciliation.hearingDate !== null,
      );
      if (error) throw new BadRequestException(error);

      const record: Partial<PscConciliation> = {
        recordAttachmentId: dto.recordAttachmentId,
        recordedById: actor.actorUserId,
      };
      if (dto.outcome === ConciliationOutcome.Agreement) {
        await this.closeByAgreement(work, locked, actor, {
          ...record,
          commitments,
        });
      } else {
        await this.endStage(work, locked, {
          outcome: dto.outcome,
          action: SanctionProcessAction.ConciliationEnded,
          actor,
          record:
            dto.outcome === ConciliationOutcome.Waived
              ? { ...record, waiverChannel: WaiverChannel.Written }
              : record,
        });
      }
      await this.record(manager, actor, incident, {
        action: AuditAction.PscConciliationOutcomeRecorded,
        newValues: {
          outcome: dto.outcome,
          recordAttachmentId: dto.recordAttachmentId,
          commitments: commitments.length,
          scheduled: conciliation.hearingDate !== null,
        },
      });
    });
  }

  /**
   * Renuncia por el formulario público (CA-22): basta la de uno de los
   * responsables; el enlace es de un solo uso. Si la etapa ya terminó, 409.
   */
  async waive(token: string, reason: string | null): Promise<void> {
    const link = await this.findWaiverLink(token);
    await this.unitOfWork.run(link.tenantId, async (work) => {
      const locked = await this.lockConciliation(work, link.sanctionProcessId);
      if (
        locked.incident.sanctionProcess!.status !==
          SanctionProcessStatus.InConciliation ||
        locked.conciliation.outcome
      ) {
        throw new ConflictException(CONCILIATION_FINISHED);
      }
      const used = await work.manager
        .getRepository(PscConciliationWaiverLink)
        .update(
          { id: link.id, usedAt: IsNull(), supersededAt: IsNull() },
          { usedAt: new Date() },
        );
      if (!used.affected) throw new BadRequestException(WAIVER_LINK_INVALID);
      await this.endStage(work, locked, {
        outcome: ConciliationOutcome.Waived,
        action: SanctionProcessAction.ConciliationWaived,
        actor: null,
        record: {
          waiverChannel: WaiverChannel.Online,
          waivedByName: link.recipientName,
          waiverReason: reason,
        },
      });
    });
  }

  /** Enlace de renuncia vigente; 400 si no existe, ya se usó o fue reemplazado. */
  async findWaiverLink(token: string): Promise<PscConciliationWaiverLink> {
    const link = await this.dataSource
      .getRepository(PscConciliationWaiverLink)
      .findOneBy({
        tokenHash: hashToken(token),
        usedAt: IsNull(),
        supersededAt: IsNull(),
      });
    if (!link) throw new BadRequestException(WAIVER_LINK_INVALID);
    return link;
  }

  /** Temporizador: la etapa se agota si venció su fecha límite sin resultado. */
  async expireIfDue(
    tenantId: string,
    processId: string,
    today: string,
  ): Promise<boolean> {
    return this.unitOfWork.run(tenantId, async (work) => {
      const locked = await this.lockConciliation(work, processId);
      const { incident, conciliation } = locked;
      if (
        incident.sanctionProcess!.status !==
          SanctionProcessStatus.InConciliation ||
        conciliation.outcome ||
        !isConciliationDue(conciliation.deadline, today)
      ) {
        return false;
      }
      await this.endStage(work, locked, {
        outcome: ConciliationOutcome.Expired,
        action: SanctionProcessAction.ConciliationTermExpired,
        actor: null,
      });
      return true;
    });
  }

  /**
   * CA-23: quien recibe el rol del comité recibe el aviso de programar la
   * audiencia de cada expediente que sigue en la etapa sin programar.
   */
  async notifyAppointedMember(
    tenantId: string,
    membershipId: string,
  ): Promise<void> {
    const { manager } = this.dataSource;
    const member = (
      await this.recipients.committeeOf(manager, tenantId, [membershipId])
    )[0];
    if (!member) return;
    const pending = await manager
      .getRepository(PscConciliation)
      .createQueryBuilder('conciliation')
      .innerJoin('conciliation.sanctionProcess', 'process')
      .where('conciliation.tenantId = :tenantId', { tenantId })
      .andWhere('conciliation.outcome IS NULL')
      .andWhere('conciliation.hearingDate IS NULL')
      .andWhere('process.status = :status', {
        status: SanctionProcessStatus.InConciliation,
      })
      .getMany();
    for (const { sanctionProcessId } of pending) {
      await this.unitOfWork.run(tenantId, async (work) => {
        const incident = await findPscIncidentOrFail(
          work.manager,
          tenantId,
          sanctionProcessId,
        );
        const conciliation = await work.manager
          .getRepository(PscConciliation)
          .findOneByOrFail({ tenantId, sanctionProcessId });
        await this.notifyPendingHearing(work, incident, conciliation, [member]);
      });
    }
  }

  /** Reserva del acta de la audiencia o del escrito de renuncia (solo en la etapa). */
  async reserveRecord(
    tenantId: string,
    processId: string,
    file: DeclaredAttachment,
    actor: AuditActor,
  ): Promise<AttachmentTarget> {
    await this.assertInConciliation(tenantId, processId);
    return this.attachments.reserve(
      recordScope(tenantId, processId),
      file,
      actor.actorUserId,
    );
  }

  async confirmRecord(
    tenantId: string,
    processId: string,
    attachmentId: string,
  ): Promise<void> {
    await this.assertInConciliation(tenantId, processId);
    await this.attachments.confirm(
      recordScope(tenantId, processId),
      attachmentId,
    );
  }

  /** Libera una reserva sin confirmar (la subida falló o se quitó del formulario). */
  cancelRecord(
    tenantId: string,
    processId: string,
    attachmentId: string,
  ): Promise<void> {
    return this.attachments.cancel(
      recordScope(tenantId, processId),
      attachmentId,
    );
  }

  private async closeByAgreement(
    work: CaseWork,
    { incident, conciliation }: LockedConciliation,
    actor: AuditActor,
    record: Partial<PscConciliation>,
  ): Promise<void> {
    const { manager } = work;
    const process = incident.sanctionProcess!;
    await this.saveOutcome(manager, conciliation, {
      ...record,
      outcome: ConciliationOutcome.Agreement,
    });
    await this.lifecycle.transition(
      manager,
      process,
      SanctionProcessAction.ConciliationAgreed,
      actor,
    );
    const found = await this.notices.caseOf(manager, incident, conciliation);
    const closure = await this.documents.issue(work, {
      process,
      template: this.flows.templateOf(
        SanctionProcessType.Coexistence,
        SanctionDocumentKind.ClosureConciliated,
      ),
      values: found.values,
    });
    await this.notices.sendClosure(work, found, closure);
    await this.notifyOutcome(work, found, closure);
  }

  /** Sin acuerdo, inasistencia, renuncia o vencimiento: vuelve a CLASIFICADO (paso 5.4). */
  private async endStage(
    work: CaseWork,
    { incident, conciliation }: LockedConciliation,
    end: StageEnd,
  ): Promise<void> {
    const { manager } = work;
    await this.saveOutcome(manager, conciliation, {
      ...end.record,
      outcome: end.outcome,
    });
    await this.lifecycle.transition(
      manager,
      incident.sanctionProcess!,
      end.action,
      end.actor,
      CONCILIATION_OUTCOME_LABELS[end.outcome],
    );
    const found = await this.notices.caseOf(manager, incident, conciliation);
    if (end.outcome === ConciliationOutcome.Expired) {
      await this.staffNotices.send(work, incident, {
        audience: StaffAudience.CouncilAndAdministration,
        message: SanctionMessageKind.ConciliationExpired,
        subject: 'Plazo de conciliación vencido',
        paragraphs: [
          `Venció el ${found.values.conciliationDeadline} sin que el Comité de Convivencia registrara el resultado. La etapa se dio por agotada y el expediente continúa con la fijación del valor y la citación a descargos.`,
        ],
      });
    } else {
      await this.notifyOutcome(work, found, null);
    }
    if (
      end.outcome === ConciliationOutcome.Waived &&
      conciliation.hearingDate
    ) {
      await this.notifyCancellation(work, found);
    }
    await this.staffNotices.assessmentReady(
      work,
      incident,
      found.values.conduct,
    );
  }

  /** Renuncia con audiencia programada: se cancela, con aviso al comité y a la parte afectada. */
  private async notifyCancellation(
    work: CaseWork,
    found: ConciliationCase,
  ): Promise<void> {
    await this.staffNotices.send(work, found.incident, {
      audience: StaffAudience.Committee,
      message: SanctionMessageKind.ConciliationCancelled,
      subject: 'Audiencia de conciliación cancelada',
      paragraphs: [
        `El investigado renunció por escrito a la conciliación. La audiencia del ${found.values.conciliationHearingDate} queda cancelada y se avisó a la parte afectada, si estaba registrada. El expediente continúa con la fijación del valor y la citación a descargos.`,
      ],
    });
    await this.notices.sendCancellation(work, found);
  }

  /** Aviso del resultado a la administración y al Consejo (con el auto de cierre si hubo acuerdo). */
  private notifyOutcome(
    work: CaseWork,
    found: ConciliationCase,
    closure: SanctionDocument | null,
  ): Promise<void> {
    const agreed = found.conciliation.outcome === ConciliationOutcome.Agreement;
    return this.staffNotices.send(work, found.incident, {
      audience: StaffAudience.CouncilAndAdministration,
      message: SanctionMessageKind.ConciliationOutcome,
      subject: 'Resultado de la conciliación',
      paragraphs: [
        `Se registró el resultado de la conciliación: ${found.values.conciliationOutcome}.`,
        agreed
          ? 'El expediente quedó CONCILIADO y cerrado sin sanción; no cuenta como antecedente para la reincidencia. Se adjunta el auto de cierre.'
          : 'El expediente continúa con la fijación del valor y la citación a descargos.',
      ],
      document: closure,
    });
  }

  private async notifyPendingHearing(
    work: CaseWork,
    incident: PscIncident,
    conciliation: PscConciliation,
    committee: readonly CaseRecipient[],
  ): Promise<void> {
    const found = await this.notices.caseOf(
      work.manager,
      incident,
      conciliation,
    );
    const counterpart = incident.affectedPartyName
      ? 'y a la parte afectada registrada'
      : 'del proceso; como no hay parte afectada registrada, la contraparte es la comunidad del conjunto, representada por el comité';
    await this.staffNotices.send(work, incident, {
      audience: StaffAudience.Committee,
      recipients: committee,
      message: SanctionMessageKind.ConciliationPending,
      subject: 'Programar audiencia de conciliación',
      paragraphs: [
        `El expediente requiere conciliación previa ante el Comité de Convivencia (${found.values.conciliationBasis}). Programe la audiencia (fecha, hora y lugar) para que se envíe la invitación a los responsables ${counterpart}.`,
        `El comité debe registrar el resultado antes del ${found.values.conciliationDeadline}.`,
      ],
    });
  }

  /** Un enlace de un solo uso por responsable (o apoderado); reemplaza los anteriores sin usar. */
  private async issueWaiverLinks(
    manager: EntityManager,
    incident: PscIncident,
    principals: readonly CaseRecipient[],
  ): Promise<Map<string, string>> {
    const repository = manager.getRepository(PscConciliationWaiverLink);
    await repository.update(
      {
        tenantId: incident.tenantId,
        sanctionProcessId: incident.sanctionProcessId,
        usedAt: IsNull(),
        supersededAt: IsNull(),
      },
      { supersededAt: new Date() },
    );
    const urls = new Map<string, string>();
    for (const recipient of principals) {
      const email = recipient.email.trim().toLowerCase();
      if (!email || urls.has(email)) continue;
      const token = generateSecureToken();
      await repository.insert({
        tenantId: incident.tenantId,
        sanctionProcessId: incident.sanctionProcessId,
        tokenHash: hashToken(token),
        recipientRole: recipient.role,
        recipientName: recipient.name,
        recipientEmail: recipient.email,
      });
      urls.set(email, this.notices.waiverUrlFor(token));
    }
    return urls;
  }

  private saveOutcome(
    manager: EntityManager,
    conciliation: PscConciliation,
    changes: Partial<PscConciliation>,
  ): Promise<PscConciliation> {
    Object.assign(conciliation, changes, { outcomeOn: todayInColombia() });
    return manager.getRepository(PscConciliation).save(conciliation);
  }

  /** Proceso bloqueado y en EN CONCILIACIÓN, con la etapa sin resultado. */
  private async lockOpen(
    work: CaseWork,
    processId: string,
  ): Promise<LockedConciliation> {
    const locked = await this.lockConciliation(work, processId);
    if (
      locked.incident.sanctionProcess!.status !==
        SanctionProcessStatus.InConciliation ||
      locked.conciliation.outcome
    ) {
      throw new ConflictException(NOT_IN_CONCILIATION);
    }
    return locked;
  }

  private async lockConciliation(
    work: CaseWork,
    processId: string,
  ): Promise<LockedConciliation> {
    const { manager, tenantId } = work;
    const locked = await this.lifecycle.lockProcess(
      manager,
      tenantId,
      processId,
    );
    if (!locked) throw new NotFoundException(SANCTION_PROCESS_NOT_FOUND);
    const incident = await findPscIncidentOrFail(manager, tenantId, processId);
    const conciliation = await manager
      .getRepository(PscConciliation)
      .findOneBy({ tenantId, sanctionProcessId: processId });
    if (!conciliation) throw new ConflictException(NOT_IN_CONCILIATION);
    return { incident, conciliation };
  }

  private async assertInConciliation(
    tenantId: string,
    processId: string,
  ): Promise<void> {
    const incident = await findPscIncidentOrFail(
      this.dataSource.manager,
      tenantId,
      processId,
    );
    if (
      incident.sanctionProcess!.status !== SanctionProcessStatus.InConciliation
    ) {
      throw new ConflictException(NOT_IN_CONCILIATION);
    }
  }

  private record(
    manager: EntityManager,
    actor: AuditActor,
    incident: PscIncident,
    entry: { action: AuditAction; newValues: Record<string, unknown> },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId: incident.tenantId,
        action: entry.action,
        entityType: AuditEntityType.SanctionProcess,
        entityId: incident.sanctionProcessId,
        newValues: entry.newValues,
        meta: actor.meta,
      },
      manager,
    );
  }
}

const recordScope = (tenantId: string, processId: string): AttachmentScope => ({
  tenantId,
  processId,
  origin: SanctionAttachmentOrigin.ConciliationRecord,
});
