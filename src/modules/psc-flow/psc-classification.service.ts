import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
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
import { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import { SanctionFlowRegistry } from '../sanction-cases/flow/sanction-flow-policy';
import { SanctionCaseDocuments } from '../sanction-cases/sanction-case-documents';
import { SanctionCaseLifecycle } from '../sanction-cases/sanction-case-lifecycle';
import { SanctionMessageKind } from '../sanction-cases/sanction-message-kind';
import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction } from '../sanction-processes/sanction-process-transitions';
import { SANCTION_PROCESS_NOT_FOUND } from '../sanction-processes/sanction-processes-query.service';
import { formatLongDate } from '../sanction-documents/template-formatters';
import type { PscIncident } from './entities/psc-incident.entity';
import {
  evidenceItemsOf,
  precedentsWithResolution,
  previousProcessCodeOf,
} from './psc-act-facts';
import { assertRegistered, findPscIncidentOrFail } from './psc-incidents';
import { StaffAudience, PscStaffNotices } from './psc-staff-notices';
import { pscOpeningValues } from './psc-template-values';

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
      if (!confirmed.conciliation.required) {
        await this.notifyAssessmentReady(work, incident, values.conduct);
      }
    });
  }

  /** Aviso al correo del Consejo: el expediente está listo para fijar el valor (paso 5.4). */
  private notifyAssessmentReady(
    work: CaseWork,
    incident: PscIncident,
    conduct: string | null | undefined,
  ): Promise<void> {
    return this.staffNotices.send(work, incident, {
      audience: StaffAudience.Council,
      message: SanctionMessageKind.AssessmentReady,
      subject: 'Fijar el valor de la multa',
      paragraphs: [
        `El expediente de la conducta «${conduct}» está listo para fijar el valor de la sanción. Un consejero debe revisar la vista previa de la citación y el desglose de la tasación y confirmarla; al hacerlo, el valor queda fijado y se envía la citación a descargos.`,
      ],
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
    // En serie: es la conexión de la transacción.
    const evidence = await evidenceItemsOf(manager, incident);
    const respondents = await this.respondents.of(
      manager,
      incident.tenantId,
      caseFile.propertyId,
    );
    const { precedents } = occurrenceOf(rule, factsOf(caseFile, confirmation));
    return pscOpeningValues({
      unitLocation: caseFile.unitLocation,
      incident,
      evidence,
      respondents: {
        capacity: respondents.capacity,
        names: respondents.people.map(({ name }) => name),
      },
      rule,
      modifierKeys: confirmation.modifierKeys,
      precedents: await precedentsWithResolution(
        manager,
        incident.tenantId,
        precedents,
      ),
      previousProcessCode: await previousProcessCodeOf(manager, incident),
      conciliation,
    });
  }
}
