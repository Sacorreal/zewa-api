import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { FineAssessmentService } from '../fine-assessment/assessment/fine-assessment.service';
import { CaseActs } from '../sanction-cases/acts/case-acts';
import { CaseRecipients } from '../sanction-cases/case-recipients';
import {
  CaseUnitOfWork,
  type CaseWork,
} from '../sanction-cases/case-unit-of-work';
import {
  SanctionAttachment,
  SanctionAttachmentOrigin,
  SanctionUploadStatus,
} from '../sanction-cases/entities/sanction-attachment.entity';
import { SanctionCaseFile } from '../sanction-cases/entities/sanction-case-file.entity';
import { RespondentCapacity } from '../sanction-cases/respondent-capacity';
import { loadCase } from '../sanction-cases/flow/case-context';
import { SanctionMessageKind } from '../sanction-cases/sanction-message-kind';
import {
  formatLongDate,
  joinNames,
} from '../sanction-documents/template-formatters';
import {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessesService } from '../sanction-processes/sanction-processes.service';
import { caseTermsOf } from '../sanction-settings/sanction-schedule';
import { SanctionScheduleService } from '../sanction-settings/sanction-schedule.service';
import { Tenant } from '../tenants/entities/tenant.entity';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import { UnitLocationSchemes } from '../properties/unit-location/unit-location-schemes';
import type { Assembly } from '../assemblies/entities/assembly.entity';
import { IpaBatchItem } from './entities/ipa-batch-item.entity';
import { IpaBatch, IpaBatchStatus } from './entities/ipa-batch.entity';
import { IpaBatchesService } from './ipa-batches.service';
import { type IpaUnitAssessment, IpaUnitAssessor } from './ipa-unit-assessment';

export interface IpaBatchConfirmationResult {
  batchId: string;
  processes: { id: string; code: string; unitLocation: string }[];
}

interface PreparedItem {
  item: IpaBatchItem;
  unitLocation: string;
  unit: IpaUnitAssessment;
}

/**
 * Confirmación del listado (paso 3.3): en una transacción abre un expediente
 * por unidad, fija su tasación, expide la citación y la envía; si una unidad
 * no se puede tasar o notificar, no se abre ninguno (409 con la lista).
 */
@Injectable()
export class IpaBatchConfirmation {
  constructor(
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly batches: IpaBatchesService,
    private readonly units: IpaUnitAssessor,
    private readonly processes: SanctionProcessesService,
    private readonly fines: FineAssessmentService,
    private readonly schedules: SanctionScheduleService,
    private readonly schemes: UnitLocationSchemes,
    private readonly acts: CaseActs,
    private readonly recipients: CaseRecipients,
    private readonly audit: AuditService,
  ) {}

  confirm(
    tenantId: string,
    batchId: string,
    actor: AuditActor,
  ): Promise<IpaBatchConfirmationResult> {
    return this.unitOfWork.run(tenantId, async (work) => {
      const { manager } = work;
      const batch = await this.batches.findDraft(manager, tenantId, batchId);
      await this.assertTenantReady(work);
      const items = await manager.getRepository(IpaBatchItem).find({
        where: { tenantId, batchId },
        relations: { property: true },
      });
      if (!items.length) {
        throw new BadRequestException('Agrega al menos una unidad al listado.');
      }
      await this.batches.assertNoCase(
        manager,
        tenantId,
        batch.assemblyId,
        items.map(({ propertyId }) => propertyId),
      );
      const prepared = await this.prepare(work, batch.assembly!, items);

      const terms = caseTermsOf(
        await this.schedules.scheduleOf(tenantId, manager),
        SanctionProcessType.AssemblyParticipation,
      );
      const processes: IpaBatchConfirmationResult['processes'] = [];
      for (const entry of prepared) {
        const process = await this.openCase(work, batch, entry, terms, actor);
        processes.push({
          id: process.id,
          code: process.code,
          unitLocation: entry.unitLocation,
        });
      }

      await manager.getRepository(IpaBatch).update(
        { id: batch.id },
        {
          status: IpaBatchStatus.Confirmed,
          confirmedAt: new Date(),
          confirmedById: actor.actorUserId,
        },
      );
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.IpaBatchConfirmed,
          entityType: AuditEntityType.IpaBatch,
          entityId: batch.id,
          newValues: {
            assemblyId: batch.assemblyId,
            processes: processes.map(({ code }) => code),
          },
          meta: actor.meta,
        },
        manager,
      );
      return { batchId: batch.id, processes };
    });
  }

  /** Tasación y destinatarios de cada unidad; cualquier bloqueo detiene todo. */
  private async prepare(
    { manager, tenantId }: CaseWork,
    assembly: Assembly,
    items: IpaBatchItem[],
  ): Promise<PreparedItem[]> {
    const scheme = await this.schemes.of(tenantId, manager);
    const prepared: PreparedItem[] = [];
    const problems: string[] = [];
    for (const item of items) {
      const unitLocation = formatUnitLocation(scheme, item.property!);
      const unit = await this.units.assess(
        manager,
        tenantId,
        assembly,
        item.propertyId,
      );
      if (unit.assessment.kind === 'BLOCKED') {
        problems.push(`${unitLocation}: ${unit.assessment.missing.join(' ')}`);
      } else if (unit.assessment.kind === 'NON_PECUNIARY') {
        problems.push(
          `${unitLocation}: la regla IPA vigente no impone una multa en dinero.`,
        );
      }
      if (item.evidenceStatus === SanctionUploadStatus.Pending) {
        problems.push(
          `${unitLocation}: la prueba no terminó de cargarse; vuelve a subirla o quítala.`,
        );
      }
      prepared.push({ item, unitLocation, unit });
    }
    if (problems.length) {
      throw new ConflictException({
        message: ['No se puede confirmar el listado:', ...problems],
      });
    }
    return prepared;
  }

  private async openCase(
    work: CaseWork,
    batch: IpaBatch,
    { item, unitLocation, unit }: PreparedItem,
    terms: SanctionCaseFile['terms'],
    actor: AuditActor,
  ) {
    const { manager, tenantId } = work;
    const assembly = batch.assembly!;
    const process = await this.processes.createWithin(
      manager,
      tenantId,
      {
        type: SanctionProcessType.AssemblyParticipation,
        propertyId: item.propertyId,
      },
      actor,
      SanctionProcessStatus.PendingNotification,
    );
    const files = manager.getRepository(SanctionCaseFile);
    await files.save(
      files.create({
        tenantId,
        sanctionProcessId: process.id,
        reason: item.reason,
        ownerNames: joinNames(unit.owners.map(({ name }) => name)),
        owners: unit.owners,
        respondentCapacity: RespondentCapacity.Owner,
        respondents: unit.owners,
        unitLocation,
        assemblyId: assembly.id,
        assemblyDate: assembly.heldOn,
        terms,
      }),
    );
    await this.fines.fix(tenantId, process.id, actor, manager);
    const evidence = await this.moveEvidence(work, item, process.id, actor);
    await manager
      .getRepository(IpaBatchItem)
      .update({ id: item.id }, { sanctionProcessId: process.id });

    const context = await loadCase(manager, tenantId, process.id);
    await this.acts.sendSummons(work, context, evidence ? [evidence] : []);
    await this.acts.notifyStaff(
      work,
      context,
      await this.recipients.staffOf(manager, tenantId),
      SanctionMessageKind.CaseOpened,
      {
        subject: `Se abrió el expediente ${process.code}`,
        title: 'Apertura de proceso sancionatorio',
        paragraphs: [
          `Se abrió el proceso por incumplimiento de la participación en la asamblea del ${formatLongDate(assembly.heldOn)} y se envió la citación a descargos al propietario y a sus apoderados.`,
        ],
        fields: [
          ['Unidad', unitLocation],
          ['Propietario(s)', context.caseFile.ownerNames],
        ],
      },
    );
    return process;
  }

  /** La prueba del listado pasa al expediente como prueba de la administración. */
  private async moveEvidence(
    { manager, tenantId }: CaseWork,
    item: IpaBatchItem,
    processId: string,
    actor: AuditActor,
  ): Promise<SanctionAttachment | null> {
    if (
      item.evidenceStatus !== SanctionUploadStatus.Uploaded ||
      !item.evidenceKey
    ) {
      return null;
    }
    const repository = manager.getRepository(SanctionAttachment);
    return repository.save(
      repository.create({
        tenantId,
        sanctionProcessId: processId,
        origin: SanctionAttachmentOrigin.AdminEvidence,
        storageKey: item.evidenceKey,
        fileName: item.evidenceFileName!,
        contentType: item.evidenceContentType!,
        sizeBytes: item.evidenceSizeBytes!,
        uploadStatus: SanctionUploadStatus.Uploaded,
        uploadedById: actor.actorUserId,
      }),
    );
  }

  /** Sigla y ciudad son variables obligatorias de los documentos. */
  private async assertTenantReady({
    manager,
    tenantId,
  }: CaseWork): Promise<void> {
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: tenantId });
    const missing = [
      !tenant.code && 'la sigla del conjunto (la registra ZEWA)',
      !tenant.city && 'la ciudad del conjunto (en el perfil del conjunto)',
    ].filter(Boolean);
    if (missing.length) {
      throw new ConflictException(
        `Antes de abrir procesos falta registrar ${missing.join(' y ')}.`,
      );
    }
  }
}
