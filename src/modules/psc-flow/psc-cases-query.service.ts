import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { FineClassificationService } from '../fine-assessment/classification/fine-classification.service';
import { PropertyRelation } from '../properties/entities/property-occupant.entity';
import { findTenantProperty } from '../properties/find-tenant-property';
import { UnitLocationSchemes } from '../properties/unit-location/unit-location-schemes';
import { registeredOccupantsOf } from '../sanction-cases/case-occupants';
import { CaseRespondents } from '../sanction-cases/case-respondents';
import { SanctionDocument } from '../sanction-cases/entities/sanction-document.entity';
import { loadCaseTrail } from '../sanction-cases/queries/case-trail';
import {
  SanctionProcess,
  SanctionProcessStatus,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import { FIRM_STATUSES } from '../sanction-processes/sanction-process-transitions';
import { formatCouncilAuthority } from '../sanction-settings/council-authority';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import { PscConciliationQueryService } from './conciliation/psc-conciliation-query.service';
import { describeIncidentTime } from './incident-time';
import { uploadedEvidenceOf } from './psc-evidence';
import { describeReportSource } from './psc-incident';
import { findPscIncidentOrFail, isRegistered } from './psc-incidents';
import {
  PscOpeningRequirements,
  type PscRequirementsView,
  requirementsView,
  unitRequirements,
} from './psc-opening-requirements';
import type {
  PscCaseDocumentView,
  PscCaseView,
  PscUnitView,
} from './psc-cases.views';

/** Lecturas del registro del hecho PSC. */
@Injectable()
export class PscCasesQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly requirements: PscOpeningRequirements,
    private readonly respondents: CaseRespondents,
    private readonly schemes: UnitLocationSchemes,
    private readonly storage: StorageService,
    private readonly classifications: FineClassificationService,
    private readonly conciliations: PscConciliationQueryService,
  ) {}

  requirementsOf(tenantId: string): Promise<PscRequirementsView> {
    return this.requirements.view(this.dataSource.manager, tenantId);
  }

  async unit(tenantId: string, propertyId: string): Promise<PscUnitView> {
    const manager = this.dataSource.manager;
    const property = await findTenantProperty(manager, tenantId, propertyId);
    const unitCases = (statuses: readonly SanctionProcessStatus[]) =>
      manager.getRepository(SanctionProcess).find({
        select: { id: true, code: true },
        where: {
          tenantId,
          propertyId,
          type: SanctionProcessType.Coexistence,
          status: In([...statuses]),
        },
        order: { createdAt: 'DESC' },
      });
    const [scheme, respondents, owners, lessees, previousCases, conciliated] =
      await Promise.all([
        this.schemes.of(tenantId),
        this.respondents.of(manager, tenantId, propertyId),
        registeredOccupantsOf(
          manager,
          tenantId,
          propertyId,
          PropertyRelation.Owner,
        ),
        registeredOccupantsOf(
          manager,
          tenantId,
          propertyId,
          PropertyRelation.Lessee,
        ),
        unitCases(FIRM_STATUSES),
        unitCases([SanctionProcessStatus.Conciliated]),
      ]);
    return {
      propertyId,
      unitLocation: formatUnitLocation(scheme, property),
      monthlyFee: property.monthlyFee,
      requirements: requirementsView(unitRequirements(property)),
      respondents,
      occupants: [
        ...owners.map((person) => ({
          ...person,
          relation: PropertyRelation.Owner,
        })),
        ...lessees.map((person) => ({
          ...person,
          relation: PropertyRelation.Lessee,
        })),
      ],
      previousCases: previousCases.map(({ id, code }) => ({ id, code })),
      conciliatedCases: conciliated.map(({ id, code }) => ({ id, code })),
    };
  }

  async detail(tenantId: string, processId: string): Promise<PscCaseView> {
    const manager = this.dataSource.manager;
    const incident = await findPscIncidentOrFail(manager, tenantId, processId);
    const process = incident.sanctionProcess!;
    const linkedCase = (id: string | null) =>
      id
        ? manager.getRepository(SanctionProcess).findOneBy({ tenantId, id })
        : null;
    const [scheme, respondents, evidence, trail, previous, breached] =
      await Promise.all([
        this.schemes.of(tenantId),
        this.respondents.of(manager, tenantId, process.propertyId),
        uploadedEvidenceOf(manager, tenantId, processId),
        loadCaseTrail(manager, tenantId, processId),
        linkedCase(incident.previousProcessId),
        linkedCase(incident.breachedAgreementProcessId),
      ]);
    const reporterProperty = incident.reporterPropertyId
      ? await findTenantProperty(manager, tenantId, incident.reporterPropertyId)
      : null;
    const unitLocation = formatUnitLocation(scheme, process.property!);
    const [confirmation, documents, conciliation] = await Promise.all([
      this.classifications.confirmationOf(tenantId, processId),
      this.documentsOf(tenantId, processId),
      this.conciliations.viewOf(incident, respondents, unitLocation),
    ]);
    const time = {
      kind: incident.timeKind,
      from: incident.timeFrom,
      to: incident.timeTo,
    };
    return {
      process: {
        id: process.id,
        code: process.code,
        type: process.type,
        status: process.status,
        propertyId: process.propertyId,
        createdAt: process.createdAt,
      },
      unitLocation,
      monthlyFee: process.property!.monthlyFee,
      editable: isRegistered(process),
      incident: {
        occurredOn: incident.occurredOn,
        time,
        timeLabel: describeIncidentTime(time),
        place: incident.place,
        reportSource: incident.reportSource,
        reportSourceOther: incident.reportSourceOther,
        reportSourceLabel: describeReportSource(
          incident.reportSource,
          incident.reportSourceOther,
        ),
        reporter: {
          name: incident.reporterName,
          contact: incident.reporterContact,
          property: reporterProperty && {
            id: reporterProperty.id,
            section: reporterProperty.section,
            unit: reporterProperty.unit,
            location: formatUnitLocation(scheme, reporterProperty),
          },
        },
        offenderCapacity: incident.offenderCapacity,
        description: incident.description,
        affectedParty: incident.affectedPartyName
          ? {
              membershipId: incident.affectedPartyMembershipId,
              name: incident.affectedPartyName,
              email: incident.affectedPartyEmail,
            }
          : null,
        previousProcess: previous
          ? { id: previous.id, code: previous.code }
          : null,
        breachedAgreementProcess: breached
          ? { id: breached.id, code: breached.code }
          : null,
        councilAuthority: {
          basis: incident.councilAuthority,
          text: formatCouncilAuthority(incident.councilAuthority),
        },
        updatedAt: incident.updatedAt,
      },
      respondents,
      evidence: await Promise.all(
        evidence.map(async ({ attachment, kind, description }) => ({
          id: attachment!.id,
          kind,
          description,
          fileName: attachment!.fileName,
          contentType: attachment!.contentType,
          sizeBytes: attachment!.sizeBytes,
          url: await this.storage.getAccessUrl(
            tenantId,
            attachment!.storageKey,
            'private',
          ),
          createdAt: attachment!.createdAt,
        })),
      ),
      classification: confirmation
        ? await this.classifications.confirmationView(confirmation)
        : null,
      documents,
      conciliation,
      ...trail,
    };
  }

  /** Actos expedidos (hoy, el auto de apertura), con su enlace temporal. */
  private async documentsOf(
    tenantId: string,
    processId: string,
  ): Promise<PscCaseDocumentView[]> {
    const documents = await this.dataSource
      .getRepository(SanctionDocument)
      .find({
        where: { tenantId, sanctionProcessId: processId },
        order: { createdAt: 'ASC' },
      });
    return Promise.all(
      documents.map(async (document) => ({
        id: document.id,
        kind: document.kind,
        title: document.title,
        issuedOn: document.issuedOn,
        url: await this.storage.getAccessUrl(
          tenantId,
          document.storageKey,
          'private',
        ),
      })),
    );
  }
}
