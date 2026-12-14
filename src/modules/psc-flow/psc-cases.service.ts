import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { todayInColombia } from '../../utils/colombia-date';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { type AuditEntry, AuditService } from '../audit/audit.service';
import { findTenantProperty } from '../properties/find-tenant-property';
import {
  SanctionAttachmentOrigin,
  SanctionUploadStatus,
} from '../sanction-cases/entities/sanction-attachment.entity';
import {
  type AttachmentScope,
  type AttachmentTarget,
  EVIDENCE_FORMATS,
  SanctionAttachments,
} from '../sanction-cases/sanction-attachments.service';
import { SanctionCaseLifecycle } from '../sanction-cases/sanction-case-lifecycle';
import {
  SanctionProcess,
  SanctionProcessStatus,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import {
  FIRM_STATUSES,
  SanctionProcessAction,
} from '../sanction-processes/sanction-process-transitions';
import { SanctionProcessesService } from '../sanction-processes/sanction-processes.service';
import { CouncilAuthorityService } from '../sanction-settings/council-authority.service';
import {
  Membership,
  MembershipStatus,
} from '../users/entities/membership.entity';
import { memberDisplayName } from '../users/member-display-name';
import type {
  PscEvidenceDetailsDto,
  PscIncidentDto,
  RegisterPscCaseDto,
  ReservePscEvidenceDto,
} from './dto/psc-case.dto';
import { PscEvidence } from './entities/psc-evidence.entity';
import { PscIncident } from './entities/psc-incident.entity';
import { pscIncidentError, ReportSource } from './psc-incident';
import { assertRegistered, findPscIncidentOrFail } from './psc-incidents';
import { PscOpeningRequirements } from './psc-opening-requirements';

/** Datos del hecho que se guardan (todo lo editable en REGISTRO). */
type IncidentFields = Pick<
  PscIncident,
  | 'occurredOn'
  | 'timeKind'
  | 'timeFrom'
  | 'timeTo'
  | 'place'
  | 'reportSource'
  | 'reportSourceOther'
  | 'reporterName'
  | 'reporterPropertyId'
  | 'reporterContact'
  | 'offenderCapacity'
  | 'description'
  | 'affectedPartyMembershipId'
  | 'affectedPartyName'
  | 'affectedPartyEmail'
  | 'previousProcessId'
  | 'breachedAgreementProcessId'
>;

const AUDITED_FIELDS: readonly (keyof IncidentFields)[] = [
  'occurredOn',
  'timeKind',
  'timeFrom',
  'timeTo',
  'place',
  'reportSource',
  'offenderCapacity',
  'description',
  'affectedPartyMembershipId',
  'affectedPartyName',
  'previousProcessId',
  'breachedAgreementProcessId',
];

const PREVIOUS_CASE_INVALID =
  'El expediente anterior debe ser un proceso de convivencia de la misma unidad con sanción en firme.';
const BREACHED_AGREEMENT_INVALID =
  'El acuerdo incumplido debe ser de un proceso de convivencia conciliado de la misma unidad.';

const evidenceScope = (
  tenantId: string,
  processId: string,
): AttachmentScope => ({
  tenantId,
  processId,
  origin: SanctionAttachmentOrigin.AdminEvidence,
});

/**
 * Registro del hecho de un proceso de convivencia (paso 5.1): alta en
 * REGISTRO, edición mientras siga allí, pruebas con tipo y descripción y
 * anulación con motivo. El número del proceso anulado no se reutiliza.
 */
@Injectable()
export class PscCasesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly processes: SanctionProcessesService,
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly attachments: SanctionAttachments,
    private readonly requirements: PscOpeningRequirements,
    private readonly councilAuthority: CouncilAuthorityService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async register(
    tenantId: string,
    { propertyId, ...dto }: RegisterPscCaseDto,
    actor: AuditActor,
  ): Promise<{ id: string; code: string }> {
    return this.dataSource.transaction(async (manager) => {
      const property = await findTenantProperty(manager, tenantId, propertyId);
      await this.requirements.assertReady(manager, tenantId, property);
      const fields = await this.incidentFields(manager, tenantId, dto, null);
      await this.assertLinkedCases(manager, tenantId, propertyId, fields, null);
      const councilAuthority = (await this.councilAuthority.basisOf(
        tenantId,
        manager,
      ))!;
      const process = await this.processes.createWithin(
        manager,
        tenantId,
        { type: SanctionProcessType.Coexistence, propertyId },
        actor,
        SanctionProcessStatus.Registered,
      );
      await manager.getRepository(PscIncident).insert({
        sanctionProcessId: process.id,
        tenantId,
        ...fields,
        councilAuthority,
        createdById: actor.actorUserId,
        updatedById: actor.actorUserId,
      });
      await this.record(manager, actor, tenantId, process.id, {
        action: AuditAction.PscCaseRegistered,
        newValues: {
          propertyId,
          occurredOn: fields.occurredOn,
          place: fields.place,
          hasAffectedParty: Boolean(fields.affectedPartyName),
          previousProcessId: fields.previousProcessId,
          breachedAgreementProcessId: fields.breachedAgreementProcessId,
        },
      });
      return { id: process.id, code: process.code };
    });
  }

  async update(
    tenantId: string,
    processId: string,
    dto: PscIncidentDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.onRegistered(tenantId, processId, async (manager, incident) => {
      const fields = await this.incidentFields(
        manager,
        tenantId,
        dto,
        incident,
      );
      await this.assertLinkedCases(
        manager,
        tenantId,
        incident.sanctionProcess!.propertyId,
        fields,
        incident,
      );
      const changed = AUDITED_FIELDS.filter(
        (field) => fields[field] !== incident[field],
      );
      await manager
        .getRepository(PscIncident)
        .update(
          { sanctionProcessId: processId, tenantId },
          { ...fields, updatedById: actor.actorUserId },
        );
      await this.record(manager, actor, tenantId, processId, {
        action: AuditAction.PscCaseUpdated,
        newValues: { changed },
      });
    });
  }

  /** ANULADO con motivo (CA-08): el proceso sigue existiendo con su número. */
  async void(
    tenantId: string,
    processId: string,
    reason: string,
    actor: AuditActor,
  ): Promise<void> {
    await this.onRegistered(tenantId, processId, (manager, incident) =>
      this.lifecycle.transition(
        manager,
        incident.sanctionProcess!,
        SanctionProcessAction.CaseVoided,
        actor,
        reason,
      ),
    );
  }

  async reserveEvidence(
    tenantId: string,
    processId: string,
    { kind, description, ...file }: ReservePscEvidenceDto,
    actor: AuditActor,
  ): Promise<AttachmentTarget> {
    await this.assertRegisteredCase(tenantId, processId);
    const scope = evidenceScope(tenantId, processId);
    const target = await this.attachments.reserve(
      scope,
      file,
      actor.actorUserId,
      EVIDENCE_FORMATS,
    );
    try {
      await this.dataSource.getRepository(PscEvidence).insert({
        attachmentId: target.id,
        sanctionProcessId: processId,
        tenantId,
        kind,
        description,
      });
    } catch (error) {
      await this.attachments.cancel(scope, target.id);
      throw error;
    }
    return target;
  }

  async confirmEvidence(
    tenantId: string,
    processId: string,
    attachmentId: string,
    actor: AuditActor,
  ): Promise<void> {
    const evidence = await this.findEvidence(tenantId, processId, attachmentId);
    await this.attachments.confirm(
      evidenceScope(tenantId, processId),
      attachmentId,
    );
    await this.audit.record({
      actorUserId: actor.actorUserId,
      tenantId,
      action: AuditAction.PscEvidenceAdded,
      entityType: AuditEntityType.SanctionProcess,
      entityId: processId,
      newValues: {
        attachmentId,
        kind: evidence.kind,
        description: evidence.description,
      },
      meta: actor.meta,
    });
  }

  async updateEvidence(
    tenantId: string,
    processId: string,
    attachmentId: string,
    { kind, description }: PscEvidenceDetailsDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.onRegistered(tenantId, processId, async (manager) => {
      const evidence = await this.findEvidence(
        tenantId,
        processId,
        attachmentId,
        manager,
      );
      await manager
        .getRepository(PscEvidence)
        .update({ attachmentId, tenantId }, { kind, description });
      await this.record(manager, actor, tenantId, processId, {
        action: AuditAction.PscEvidenceUpdated,
        previousValues: {
          attachmentId,
          kind: evidence.kind,
          description: evidence.description,
        },
        newValues: { attachmentId, kind, description },
      });
    });
  }

  /** Una subida pendiente se cancela; una confirmada se quita (solo en REGISTRO). */
  async removeEvidence(
    tenantId: string,
    processId: string,
    attachmentId: string,
    actor: AuditActor,
  ): Promise<void> {
    const scope = evidenceScope(tenantId, processId);
    await this.assertRegisteredCase(tenantId, processId);
    const evidence = await this.findEvidence(tenantId, processId, attachmentId);
    if (evidence.attachment!.uploadStatus === SanctionUploadStatus.Pending) {
      await this.attachments.cancel(scope, attachmentId);
      return;
    }
    const key = await this.onRegistered(
      tenantId,
      processId,
      async (manager) => {
        const key = await this.attachments.removeUploaded(
          manager,
          scope,
          attachmentId,
        );
        await this.record(manager, actor, tenantId, processId, {
          action: AuditAction.PscEvidenceRemoved,
          previousValues: {
            attachmentId,
            kind: evidence.kind,
            description: evidence.description,
          },
        });
        return key;
      },
    );
    await this.storage.removeQuietly(tenantId, key);
  }

  private async assertRegisteredCase(
    tenantId: string,
    processId: string,
  ): Promise<void> {
    const incident = await findPscIncidentOrFail(
      this.dataSource.manager,
      tenantId,
      processId,
    );
    assertRegistered(incident.sanctionProcess!);
  }

  /** Transacción con el proceso bloqueado y en REGISTRO (409 si no). */
  private onRegistered<T>(
    tenantId: string,
    processId: string,
    operation: (manager: EntityManager, incident: PscIncident) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      await this.lifecycle.lockProcess(manager, tenantId, processId);
      const incident = await findPscIncidentOrFail(
        manager,
        tenantId,
        processId,
      );
      assertRegistered(incident.sanctionProcess!);
      return operation(manager, incident);
    });
  }

  private async findEvidence(
    tenantId: string,
    processId: string,
    attachmentId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<PscEvidence> {
    const evidence = await manager.getRepository(PscEvidence).findOne({
      where: { attachmentId, tenantId, sanctionProcessId: processId },
      relations: { attachment: true },
    });
    if (!evidence) {
      throw new BadRequestException('La prueba indicada no existe.');
    }
    return evidence;
  }

  /** Valida la coherencia y resuelve la parte afectada y la unidad de quien reporta. */
  private async incidentFields(
    manager: EntityManager,
    tenantId: string,
    dto: PscIncidentDto,
    current: PscIncident | null,
  ): Promise<IncidentFields> {
    const affectedPartyMembershipId = dto.affectedPartyMembershipId ?? null;
    const input = {
      occurredOn: dto.occurredOn,
      time: {
        kind: dto.timeKind,
        from: dto.timeFrom ?? null,
        to: dto.timeTo ?? null,
      },
      reportSource: dto.reportSource,
      reportSourceOther: dto.reportSourceOther ?? null,
      affectedPartyMembershipId,
      affectedPartyName: dto.affectedPartyName ?? null,
      affectedPartyEmail: dto.affectedPartyEmail ?? null,
    };
    const error = pscIncidentError(input, todayInColombia());
    if (error) throw new BadRequestException(error);

    const reporterPropertyId = dto.reporterPropertyId ?? null;
    if (reporterPropertyId) {
      await findTenantProperty(manager, tenantId, reporterPropertyId);
    }
    const affected = affectedPartyMembershipId
      ? await this.censusParty(
          manager,
          tenantId,
          affectedPartyMembershipId,
          current,
        )
      : { name: input.affectedPartyName, email: input.affectedPartyEmail };

    return {
      occurredOn: dto.occurredOn,
      timeKind: dto.timeKind,
      timeFrom: input.time.from,
      timeTo: input.time.to,
      place: dto.place,
      reportSource: dto.reportSource,
      reportSourceOther:
        dto.reportSource === ReportSource.Other
          ? input.reportSourceOther
          : null,
      reporterName: dto.reporterName ?? null,
      reporterPropertyId,
      reporterContact: dto.reporterContact ?? null,
      offenderCapacity: dto.offenderCapacity,
      description: dto.description,
      affectedPartyMembershipId,
      affectedPartyName: affected.name,
      affectedPartyEmail: affected.email,
      previousProcessId: dto.previousProcessId ?? null,
      breachedAgreementProcessId: dto.breachedAgreementProcessId ?? null,
    };
  }

  /**
   * Persona del censo como parte afectada: se copia su nombre y correo. Si ya
   * era la parte afectada, se conserva la copia aunque hoy esté revocada.
   */
  private async censusParty(
    manager: EntityManager,
    tenantId: string,
    membershipId: string,
    current: PscIncident | null,
  ): Promise<{ name: string; email: string | null }> {
    if (current?.affectedPartyMembershipId === membershipId) {
      return {
        name: current.affectedPartyName!,
        email: current.affectedPartyEmail,
      };
    }
    const membership = await manager.getRepository(Membership).findOne({
      where: { id: membershipId, tenantId },
      relations: { user: true },
    });
    if (!membership || membership.status === MembershipStatus.Revoked) {
      throw new BadRequestException(
        'La parte afectada no es una persona vigente del censo.',
      );
    }
    const email = membership.user?.email ?? null;
    return { name: memberDisplayName(membership, email ?? ''), email };
  }

  /**
   * Expedientes vinculados que cambian: la multa sucesiva (un PSC sancionado
   * en firme de la misma unidad) y el acuerdo incumplido (un PSC conciliado
   * de la misma unidad).
   */
  private async assertLinkedCases(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
    fields: IncidentFields,
    current: PscIncident | null,
  ): Promise<void> {
    const { previousProcessId, breachedAgreementProcessId } = fields;
    if (previousProcessId && previousProcessId !== current?.previousProcessId) {
      await this.assertLinkedCase(
        manager,
        { tenantId, propertyId, processId: previousProcessId },
        FIRM_STATUSES,
        PREVIOUS_CASE_INVALID,
      );
    }
    if (
      breachedAgreementProcessId &&
      breachedAgreementProcessId !== current?.breachedAgreementProcessId
    ) {
      await this.assertLinkedCase(
        manager,
        { tenantId, propertyId, processId: breachedAgreementProcessId },
        [SanctionProcessStatus.Conciliated],
        BREACHED_AGREEMENT_INVALID,
      );
    }
  }

  private async assertLinkedCase(
    manager: EntityManager,
    link: { tenantId: string; propertyId: string; processId: string },
    statuses: readonly SanctionProcessStatus[],
    message: string,
  ): Promise<void> {
    const linked = await manager.getRepository(SanctionProcess).findOneBy({
      id: link.processId,
      tenantId: link.tenantId,
      type: SanctionProcessType.Coexistence,
      propertyId: link.propertyId,
    });
    if (!linked || !statuses.includes(linked.status)) {
      throw new BadRequestException(message);
    }
  }

  private record(
    manager: EntityManager,
    actor: AuditActor,
    tenantId: string,
    processId: string,
    entry: Pick<AuditEntry, 'action' | 'previousValues' | 'newValues'>,
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId,
        action: entry.action,
        entityType: AuditEntityType.SanctionProcess,
        entityId: processId,
        previousValues: entry.previousValues ?? null,
        newValues: entry.newValues ?? null,
        meta: actor.meta,
      },
      manager,
    );
  }
}
