import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { todayInColombia } from '../../utils/colombia-date';
import type { AuditActor } from '../audit/audit-actor';
import { type FineAssessmentOutcome } from '../fine-assessment/assessment/fine-assessor';
import { FineAssessmentService } from '../fine-assessment/assessment/fine-assessment.service';
import { FineClassificationService } from '../fine-assessment/classification/fine-classification.service';
import { UnitLocationSchemes } from '../properties/unit-location/unit-location-schemes';
import { CaseActs } from '../sanction-cases/acts/case-acts';
import type { CaseAudience } from '../sanction-cases/case-audience';
import { defenseDeadlines } from '../sanction-cases/case-deadlines';
import { CaseRecipients } from '../sanction-cases/case-recipients';
import {
  type CaseRespondentSet,
  CaseRespondents,
} from '../sanction-cases/case-respondents';
import {
  type CaseWork,
  CaseUnitOfWork,
} from '../sanction-cases/case-unit-of-work';
import {
  type CaseOwner,
  SanctionCaseFile,
} from '../sanction-cases/entities/sanction-case-file.entity';
import { loadCase } from '../sanction-cases/flow/case-context';
import { describeRespondentCapacity } from '../sanction-cases/respondent-capacity';
import { SanctionCaseLifecycle } from '../sanction-cases/sanction-case-lifecycle';
import { SanctionMessageKind } from '../sanction-cases/sanction-message-kind';
import { sanctionClassValues } from '../sanction-documents/sanction-class-values';
import {
  formatLongDate,
  joinNames,
} from '../sanction-documents/template-formatters';
import {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction } from '../sanction-processes/sanction-process-transitions';
import { SANCTION_PROCESS_NOT_FOUND } from '../sanction-processes/sanction-processes-query.service';
import {
  type CaseTerms,
  caseTermsOf,
} from '../sanction-settings/sanction-schedule';
import { SanctionScheduleService } from '../sanction-settings/sanction-schedule.service';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import { PscConciliation } from './conciliation/entities/psc-conciliation.entity';
import type { PscIncident } from './entities/psc-incident.entity';
import { pscActValues } from './psc-act-facts';
import { findPscIncidentOrFail } from './psc-incidents';
import { summonsBlockers } from './psc-summons-readiness';
import {
  calculationFacts,
  type PscSummonsPreview,
  SUMMONS_PREVIEW_VARIABLES,
} from './psc-summons.views';
import { PscStaffNotices, StaffAudience } from './psc-staff-notices';

const NOT_CLASSIFIED =
  'El valor se fija y la citación se envía solo con el proceso clasificado.';
export const CONCILIATION_PENDING =
  'La conducta confirmada exige la conciliación previa ante el Comité de Convivencia: el expediente no se cita sin pasar por esa etapa.';

/**
 * CA-11: si la conducta exige la conciliación, no se cita hasta que la etapa
 * termine sin acuerdo (sin acuerdo, inasistencia, renuncia o vencimiento).
 */
async function isConciliationPending(
  manager: EntityManager,
  { tenantId, sanctionProcessId }: PscIncident,
  required: boolean,
): Promise<boolean> {
  if (!required) return false;
  const conciliation = await manager
    .getRepository(PscConciliation)
    .findOneBy({ tenantId, sanctionProcessId });
  return !conciliation?.outcome;
}

/** Lo que decide si se puede citar, calculado igual en la vista previa y en la confirmación. */
interface SummonsReadiness {
  outcome: FineAssessmentOutcome;
  modifierKeys: string[];
  conciliationRequired: boolean;
  respondents: CaseRespondentSet;
  owners: CaseOwner[];
  audience: CaseAudience;
  terms: CaseTerms;
  blockers: string[];
}

/** El cálculo o el censo impiden citar: se avisa a la administración y se responde 409. */
class SummonsBlockedError extends Error {
  constructor(readonly reasons: string[]) {
    super('Citación bloqueada');
  }
}

/**
 * Pasos 5.4 y 5.5 del flujo PSC: un consejero revisa la vista previa de la
 * citación y la confirma. En una transacción se fijan los responsables, los
 * plazos y la tasación (con el consejero como actor), y se envía la citación
 * a descargos; el plazo corre desde su entrega (motor común del expediente).
 */
@Injectable()
export class PscSummonsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly classifications: FineClassificationService,
    private readonly assessments: FineAssessmentService,
    private readonly respondents: CaseRespondents,
    private readonly recipients: CaseRecipients,
    private readonly schedules: SanctionScheduleService,
    private readonly schemes: UnitLocationSchemes,
    private readonly acts: CaseActs,
    private readonly staffNotices: PscStaffNotices,
  ) {}

  async preview(
    tenantId: string,
    processId: string,
  ): Promise<PscSummonsPreview> {
    const { manager } = this.dataSource;
    const incident = await findPscIncidentOrFail(manager, tenantId, processId);
    assertClassified(incident);
    const readiness = await this.readinessOf(manager, incident);
    const { calculation, rule } = readiness.outcome;
    const facts = calculationFacts(calculation);
    const values = {
      ...(await pscActValues(
        manager,
        incident,
        rule && {
          rule,
          modifierKeys: readiness.modifierKeys,
          precedents: facts.precedents,
        },
      )),
      ...sanctionClassValues(facts.outcome, null),
      sanctionBasis: facts.basis,
    };
    return {
      processId,
      status: incident.sanctionProcess!.status,
      ready: !readiness.conciliationRequired && !readiness.blockers.length,
      blockers: readiness.blockers,
      conciliationRequired: readiness.conciliationRequired,
      respondents: {
        capacity: readiness.respondents.capacity,
        warning: readiness.respondents.warning,
        people: readiness.respondents.people.map(({ name, email }) => ({
          name,
          hasEmail: Boolean(email),
        })),
      },
      informed: readiness.audience.informed.map(({ name }) => ({ name })),
      calculation,
      defenseTermDays: readiness.terms.defenseTermDays,
      expectedDefenseDeadline: defenseDeadlines(
        todayInColombia(),
        readiness.terms,
      ).defenseDeadline,
      summons: Object.fromEntries(
        SUMMONS_PREVIEW_VARIABLES.map((key) => [key, values[key] ?? null]),
      ) as PscSummonsPreview['summons'],
    };
  }

  /**
   * Fija la tasación y envía la citación. 409 si el proceso no está
   * clasificado, si la conducta exige conciliación o si algo impide citar
   * (en ese caso, la administración recibe el aviso con el motivo).
   */
  async confirm(
    tenantId: string,
    processId: string,
    actor: AuditActor,
  ): Promise<{ status: SanctionProcessStatus }> {
    try {
      return await this.unitOfWork.run(tenantId, (work) =>
        this.issueSummons(work, processId, actor),
      );
    } catch (error) {
      if (!(error instanceof SummonsBlockedError)) throw error;
      await this.notifyBlocked(tenantId, processId, error.reasons);
      throw new ConflictException({
        message: [
          'No se puede fijar el valor ni enviar la citación:',
          ...error.reasons,
        ],
      });
    }
  }

  private async issueSummons(
    work: CaseWork,
    processId: string,
    actor: AuditActor,
  ): Promise<{ status: SanctionProcessStatus }> {
    const { manager, tenantId } = work;
    const incident = await this.lockClassified(work, processId);
    const readiness = await this.readinessOf(manager, incident);
    if (readiness.conciliationRequired) {
      throw new ConflictException(CONCILIATION_PENDING);
    }
    if (readiness.blockers.length) {
      throw new SummonsBlockedError(readiness.blockers);
    }

    await this.openCaseFile(manager, incident, readiness);
    await this.assessments.fix(tenantId, processId, actor, manager);
    await this.lifecycle.transition(
      manager,
      incident.sanctionProcess!,
      SanctionProcessAction.SummonsIssued,
      actor,
    );
    const context = await loadCase(manager, tenantId, processId);
    const summons = await this.acts.sendSummons(work, context, []);
    const respondents = readiness.respondents.people.map(({ name }) => name);
    await this.staffNotices.send(work, incident, {
      audience: StaffAudience.CouncilAndAdministration,
      message: SanctionMessageKind.CaseOpened,
      subject: 'Citación a descargos enviada',
      paragraphs: [
        `Se notificó la citación a descargos a ${joinNames(respondents)} (${describeRespondentCapacity({ capacity: readiness.respondents.capacity, names: respondents })}), responsables del proceso, y a quienes corresponda la copia informativa.`,
        `Si la citación se entrega hoy, el plazo para presentar descargos vence el ${formatLongDate(defenseDeadlines(todayInColombia(), readiness.terms).defenseDeadline)}.`,
      ],
      document: summons,
    });
    return { status: context.process.status };
  }

  private async readinessOf(
    manager: EntityManager,
    incident: PscIncident,
  ): Promise<SummonsReadiness> {
    const { tenantId, sanctionProcessId: processId } = incident;
    const { propertyId } = incident.sanctionProcess!;
    // En serie: `manager` puede ser el de una transacción (una sola conexión).
    const confirmation = await this.classifications.confirmationOf(
      tenantId,
      processId,
      manager,
    );
    const outcome = await this.assessments.preview(
      tenantId,
      processId,
      manager,
    );
    const respondents = await this.respondents.of(
      manager,
      tenantId,
      propertyId,
    );
    const owners = await this.recipients.ownersOf(
      manager,
      tenantId,
      propertyId,
    );
    const audience = await this.recipients.audienceOf(
      manager,
      tenantId,
      propertyId,
      {
        capacity: respondents.capacity,
        respondents: respondents.people,
        owners,
      },
    );
    const terms = caseTermsOf(
      await this.schedules.scheduleOf(tenantId, manager),
      SanctionProcessType.Coexistence,
    );
    return {
      outcome,
      modifierKeys: confirmation?.modifierKeys ?? [],
      conciliationRequired: await isConciliationPending(
        manager,
        incident,
        confirmation?.conciliation?.required ?? false,
      ),
      respondents,
      owners,
      audience,
      terms,
      blockers: summonsBlockers({
        calculation: outcome.calculation,
        respondents: respondents.people,
        audience,
      }),
    };
  }

  /** Expediente del motor: responsables, propietarios y plazos fijados al citar. */
  private async openCaseFile(
    manager: EntityManager,
    incident: PscIncident,
    { respondents, owners, terms }: SummonsReadiness,
  ): Promise<void> {
    const process = incident.sanctionProcess!;
    const scheme = await this.schemes.of(incident.tenantId, manager);
    const files = manager.getRepository(SanctionCaseFile);
    await files.save(
      files.create({
        tenantId: incident.tenantId,
        sanctionProcessId: process.id,
        reason: incident.description,
        ownerNames: joinNames(owners.map(({ name }) => name)),
        owners,
        respondentCapacity: respondents.capacity,
        respondents: respondents.people,
        unitLocation: formatUnitLocation(scheme, process.property!),
        assemblyId: null,
        assemblyDate: null,
        terms,
      }),
    );
  }

  /** Aviso a la administración: falta un dato para fijar el valor o citar (fuera de la transacción fallida). */
  private notifyBlocked(
    tenantId: string,
    processId: string,
    reasons: string[],
  ): Promise<void> {
    return this.unitOfWork.run(tenantId, async (work) => {
      const incident = await findPscIncidentOrFail(
        work.manager,
        tenantId,
        processId,
      );
      await this.staffNotices.send(work, incident, {
        audience: StaffAudience.Administration,
        message: SanctionMessageKind.AssessmentBlocked,
        subject: 'No se pudo fijar el valor ni enviar la citación',
        paragraphs: [
          `El Consejo intentó confirmar la citación, pero falta información: ${reasons.join(' ')}`,
          'Corríjala (cuota de la unidad en la ficha del inmueble o correo de los responsables en el censo) para que el Consejo vuelva a confirmar.',
        ],
      });
    });
  }

  /** Proceso bloqueado (`FOR UPDATE`) y CLASIFICADO; 404 si no es del conjunto. */
  private async lockClassified(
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
    assertClassified(incident);
    return incident;
  }
}

function assertClassified({ sanctionProcess }: PscIncident): void {
  if (sanctionProcess!.status !== SanctionProcessStatus.Classified) {
    throw new ConflictException(NOT_CLASSIFIED);
  }
}
