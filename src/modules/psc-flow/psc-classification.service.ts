import { Injectable, NotFoundException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import type { AuditActor } from '../audit/audit-actor';
import { factsOf } from '../fine-assessment/case/fine-case-facts';
import {
  type ConfirmedClassification,
  FineClassificationService,
} from '../fine-assessment/classification/fine-classification.service';
import type { ConfirmFineClassificationDto } from '../fine-assessment/dto/fine-assessment.dto';
import { occurrenceOf } from '../fine-assessment/rules/fine-calculator';
import { CaseRespondents } from '../sanction-cases/case-respondents';
import {
  type CaseWork,
  CaseUnitOfWork,
} from '../sanction-cases/case-unit-of-work';
import { SanctionCaseFile } from '../sanction-cases/entities/sanction-case-file.entity';
import { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import { SanctionFlowRegistry } from '../sanction-cases/flow/sanction-flow-policy';
import { SanctionCaseDocuments } from '../sanction-cases/sanction-case-documents';
import { SanctionCaseLifecycle } from '../sanction-cases/sanction-case-lifecycle';
import { SanctionMessageKind } from '../sanction-cases/sanction-message-kind';
import {
  SanctionProcess,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction } from '../sanction-processes/sanction-process-transitions';
import { SANCTION_PROCESS_NOT_FOUND } from '../sanction-processes/sanction-processes-query.service';
import { formatLongDate } from '../sanction-documents/template-formatters';
import type { PscIncident } from './entities/psc-incident.entity';
import { uploadedEvidenceOf } from './psc-evidence';
import { assertRegistered, findPscIncidentOrFail } from './psc-incidents';
import { StaffAudience, PscStaffNotices } from './psc-staff-notices';
import { type PscPrecedentItem, pscOpeningValues } from './psc-template-values';

const NOT_REGISTERED =
  'La clasificación solo se confirma o se descarta mientras el proceso está en registro.';

/**
 * Pasos 5.2 y 5.3 del flujo PSC: la confirmación de la clasificación por un
 * consejero (REGISTRO → CLASIFICADO, decisión de conciliación, AUTO DE
 * APERTURA PSC y aviso a la administración y al Consejo) o el descarte del
 * proceso (REGISTRO → ANULADO). No se exige sesión ni acta del Consejo:
 * queda registrado quién lo hizo y cuándo.
 */
@Injectable()
export class PscClassificationService {
  constructor(
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly classifications: FineClassificationService,
    private readonly documents: SanctionCaseDocuments,
    private readonly flows: SanctionFlowRegistry,
    private readonly respondents: CaseRespondents,
    private readonly staffNotices: PscStaffNotices,
  ) {}

  async confirm(
    tenantId: string,
    processId: string,
    dto: ConfirmFineClassificationDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const incident = await this.lockRegistered(work, processId);
      const process = incident.sanctionProcess!;
      const confirmed = await this.classifications.confirm(
        work.manager,
        tenantId,
        processId,
        dto,
        actor,
      );
      await this.lifecycle.transition(
        work.manager,
        process,
        SanctionProcessAction.ClassificationConfirmed,
        actor,
      );
      const values = await this.openingValues(
        work.manager,
        incident,
        confirmed,
      );
      const openingOrder = await this.documents.issue(work, {
        process,
        template: this.flows.templateOf(
          SanctionProcessType.Coexistence,
          SanctionDocumentKind.PscOpeningOrder,
        ),
        values,
      });
      await this.staffNotices.send(work, incident, {
        audience: StaffAudience.CouncilAndAdministration,
        message: SanctionMessageKind.ClassificationConfirmed,
        subject: 'Clasificación confirmada',
        paragraphs: [
          `El Consejo de Administración confirmó la conducta «${values.conduct}» y ordenó abrir la investigación. ${values.nextStep}`,
          'Se adjunta el auto de apertura del expediente.',
        ],
        document: openingOrder,
      });
    });
  }

  /** El hecho no es sancionable: ANULADO con la justificación del consejero. */
  async discard(
    tenantId: string,
    processId: string,
    reason: string,
    actor: AuditActor,
  ): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const incident = await this.lockRegistered(work, processId);
      await this.lifecycle.transition(
        work.manager,
        incident.sanctionProcess!,
        SanctionProcessAction.CaseDiscarded,
        actor,
        reason,
      );
      await this.staffNotices.send(work, incident, {
        audience: StaffAudience.CouncilAndAdministration,
        message: SanctionMessageKind.CaseDiscarded,
        subject: 'Proceso descartado',
        paragraphs: [
          `El Consejo de Administración descartó el proceso por considerar que el hecho no es sancionable. Justificación: ${reason}`,
          'El expediente quedó ANULADO y su número no se reutiliza.',
        ],
      });
    });
  }

  /** Aviso al correo del Consejo: el agente terminó la clasificación (paso 5.2). */
  async notifyClassificationReady(
    tenantId: string,
    processId: string,
    classified: boolean,
  ): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const incident = await findPscIncidentOrFail(
        work.manager,
        tenantId,
        processId,
      );
      await this.staffNotices.send(work, incident, {
        audience: StaffAudience.Council,
        message: SanctionMessageKind.ClassificationReady,
        subject: 'Clasificación lista para revisar',
        paragraphs: [
          `El agente terminó la clasificación del hecho ocurrido el ${formatLongDate(incident.occurredOn)}. Un consejero debe revisar la conducta propuesta y confirmarla, cambiarla con justificación o descartar el proceso.`,
          classified
            ? 'El monto sugerido no es el valor de la multa hasta que el Consejo confirme la clasificación.'
            : 'El agente no ubicó el hecho en una conducta del catálogo: el Consejo puede clasificarlo a mano, con justificación, o descartar el proceso.',
        ],
      });
    });
  }

  /** Proceso bloqueado (`FOR UPDATE`) y en REGISTRO; 404 si no es del conjunto. */
  private async lockRegistered(
    work: CaseWork,
    processId: string,
  ): Promise<PscIncident> {
    const locked = await this.lifecycle.lockProcess(
      work.manager,
      work.tenantId,
      processId,
    );
    if (!locked) throw new NotFoundException(SANCTION_PROCESS_NOT_FOUND);
    const incident = await findPscIncidentOrFail(
      work.manager,
      work.tenantId,
      processId,
    );
    assertRegistered(incident.sanctionProcess!, NOT_REGISTERED);
    return incident;
  }

  private async openingValues(
    manager: EntityManager,
    incident: PscIncident,
    { caseFile, rule, confirmation, conciliation }: ConfirmedClassification,
  ) {
    const { tenantId } = incident;
    // En serie: es la conexión de la transacción.
    const evidence = await uploadedEvidenceOf(
      manager,
      tenantId,
      incident.sanctionProcessId,
    );
    const respondents = await this.respondents.of(
      manager,
      tenantId,
      caseFile.propertyId,
    );
    const { precedents } = occurrenceOf(rule, factsOf(caseFile, confirmation));
    const precedentItems = await precedentsWithResolution(
      manager,
      tenantId,
      precedents,
    );
    const previous = incident.previousProcessId
      ? await manager
          .getRepository(SanctionProcess)
          .findOneBy({ tenantId, id: incident.previousProcessId })
      : null;
    return pscOpeningValues({
      unitLocation: caseFile.unitLocation,
      incident,
      evidence: evidence.map(({ kind, description, attachment }) => ({
        kind,
        description,
        fileName: attachment!.fileName,
      })),
      respondents: {
        capacity: respondents.capacity,
        names: respondents.people.map(({ name }) => name),
      },
      rule,
      modifierKeys: confirmation.modifierKeys,
      precedents: precedentItems,
      previousProcessCode: previous?.code ?? null,
      conciliation,
    });
  }
}

/** Número y fecha de la resolución de cada antecedente, si su expediente la tiene. */
async function precedentsWithResolution(
  manager: EntityManager,
  tenantId: string,
  precedents: readonly {
    processId: string;
    code: string;
    occurredOn: string;
  }[],
): Promise<PscPrecedentItem[]> {
  if (!precedents.length) return [];
  const files = await manager.getRepository(SanctionCaseFile).find({
    select: {
      sanctionProcessId: true,
      resolutionNumber: true,
      resolutionIssuedOn: true,
    },
    where: {
      tenantId,
      sanctionProcessId: In(precedents.map(({ processId }) => processId)),
    },
  });
  const byProcess = new Map(
    files.map((file) => [file.sanctionProcessId, file]),
  );
  return precedents.map(({ processId, code, occurredOn }) => ({
    code,
    occurredOn,
    resolutionNumber: byProcess.get(processId)?.resolutionNumber ?? null,
    resolutionIssuedOn: byProcess.get(processId)?.resolutionIssuedOn ?? null,
  }));
}
