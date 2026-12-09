import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  FineCaseSource,
  type FineCaseFile,
} from '../../fine-assessment/case/fine-case-file';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { IpaFineFacts } from '../ipa-fine-facts';
import { findIpaCaseFile } from './ipa-case-files';

/** Expediente IPA tal como lo tasa el sistema (fecha del hecho = la asamblea). */
@Injectable()
export class IpaFineCaseSource extends FineCaseSource {
  readonly processType = SanctionProcessType.AssemblyParticipation;

  constructor(
    private readonly dataSource: DataSource,
    private readonly facts: IpaFineFacts,
  ) {
    super();
  }

  async load(
    tenantId: string,
    processId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<FineCaseFile | null> {
    const file = await findIpaCaseFile(manager, tenantId, processId);
    if (!file?.assemblyId || !file.assemblyDate) return null;
    const process = file.sanctionProcess!;
    const ownerIds = file.owners.map(({ membershipId }) => membershipId);
    const request = await this.facts.requestFor(manager, tenantId, {
      propertyId: process.propertyId,
      assemblyId: file.assemblyId,
      heldOn: file.assemblyDate,
      ownerIds,
      processId,
    });
    return {
      processId,
      processCode: process.code,
      type: this.processType,
      occurredOn: file.assemblyDate,
      assemblyId: file.assemblyId,
      propertyId: process.propertyId,
      ownerIds,
      respondentIds: ownerIds,
      unitLocation: file.unitLocation,
      monthlyFee: request.monthlyFee,
      fallbackRule: request.fallbackRule,
      precedents: request.facts.precedents,
      successiveAmounts: [],
      allegation: null,
      statement: null,
      evidence: [],
      hasAffectedParty: false,
      breachedAgreementOf: null,
    };
  }
}
