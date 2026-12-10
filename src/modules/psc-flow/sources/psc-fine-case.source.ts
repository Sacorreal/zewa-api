import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import {
  type ContextDocumentRef,
  fingerprintOf,
} from '../../ai-context/agent-context/agent-context.types';
import {
  type FineCaseFile,
  FineCaseSource,
} from '../../fine-assessment/case/fine-case-file';
import { PropertyRelation } from '../../properties/entities/property-occupant.entity';
import { UnitLocationSchemes } from '../../properties/unit-location/unit-location-schemes';
import { registeredOccupantsOf } from '../../sanction-cases/case-occupants';
import { CaseRespondents } from '../../sanction-cases/case-respondents';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { formatUnitLocation } from '../../tenants/unit-location-scheme';
import { findPscIncident } from '../psc-incidents';
import { uploadedEvidenceOf } from '../psc-evidence';
import { firmPrecedentsOf, successiveAmountsOf } from './psc-fine-facts';

/**
 * Expediente de convivencia tal como lo tasa y clasifica el sistema
 * (FLUJO PSC, apartado 6). Sin constante de respaldo: cada conducta tiene su
 * tarifa en la tabla del conjunto.
 */
@Injectable()
export class PscFineCaseSource extends FineCaseSource {
  readonly processType = SanctionProcessType.Coexistence;

  constructor(
    private readonly dataSource: DataSource,
    private readonly respondents: CaseRespondents,
    private readonly schemes: UnitLocationSchemes,
    private readonly storage: StorageService,
  ) {
    super();
  }

  async load(
    tenantId: string,
    processId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<FineCaseFile | null> {
    const incident = await findPscIncident(manager, tenantId, processId);
    if (!incident) return null;
    const process = incident.sanctionProcess!;
    const property = process.property!;
    // En serie: `manager` puede ser el de una transacción (una sola conexión).
    const owners = await registeredOccupantsOf(
      manager,
      tenantId,
      process.propertyId,
      PropertyRelation.Owner,
    );
    const respondents = await this.respondents.of(
      manager,
      tenantId,
      process.propertyId,
    );
    const scheme = await this.schemes.of(tenantId, manager);
    const precedents = await firmPrecedentsOf(
      manager,
      tenantId,
      processId,
      incident.occurredOn,
    );
    const successiveAmounts = await successiveAmountsOf(
      manager,
      tenantId,
      incident.previousProcessId,
    );
    const files = await uploadedEvidenceOf(manager, tenantId, processId);
    return {
      processId,
      processCode: process.code,
      type: this.processType,
      occurredOn: incident.occurredOn,
      assemblyId: null,
      propertyId: process.propertyId,
      ownerIds: owners.map(({ membershipId }) => membershipId),
      respondentIds: respondents.people.map(({ membershipId }) => membershipId),
      unitLocation: formatUnitLocation(scheme, property),
      monthlyFee: property.monthlyFee,
      fallbackRule: null,
      precedents,
      successiveAmounts,
      allegation: incident.description,
      statement: null,
      evidence: files.map(
        ({ attachment, description }): ContextDocumentRef => ({
          id: attachment!.id,
          name: description,
          fileName: attachment!.fileName,
          contentType: attachment!.contentType,
          sizeBytes: attachment!.sizeBytes,
          fingerprint: fingerprintOf(attachment!.storageKey),
          read: () => this.storage.read(tenantId, attachment!.storageKey),
        }),
      ),
      hasAffectedParty: Boolean(incident.affectedPartyName),
      breachedAgreementOf: null,
    };
  }
}
