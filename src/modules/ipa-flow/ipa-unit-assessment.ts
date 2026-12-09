import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FineAssessor } from '../fine-assessment/assessment/fine-assessor';
import type { CaseOwner } from '../sanction-cases/entities/sanction-case-file.entity';
import { CaseRecipients } from '../sanction-cases/case-recipients';
import type { Assembly } from '../assemblies/entities/assembly.entity';
import type { IpaItemAssessment } from './ipa-batch.views';
import { IpaFineFacts } from './ipa-fine-facts';

export const NO_OWNERS =
  'La unidad no tiene propietarios registrados en el censo; sin ellos no se puede notificar.';

export interface IpaUnitAssessment {
  owners: CaseOwner[];
  assessment: IpaItemAssessment;
}

/**
 * Tasación prevista de una unidad del listado (la misma que se fijará al
 * confirmar) con sus propietarios: sin propietarios en el censo no se abre.
 */
@Injectable()
export class IpaUnitAssessor {
  constructor(
    private readonly recipients: CaseRecipients,
    private readonly facts: IpaFineFacts,
    private readonly assessor: FineAssessor,
  ) {}

  async assess(
    manager: EntityManager,
    tenantId: string,
    assembly: Assembly,
    propertyId: string,
  ): Promise<IpaUnitAssessment> {
    const owners = await this.recipients.ownersOf(
      manager,
      tenantId,
      propertyId,
    );
    const request = await this.facts.requestFor(manager, tenantId, {
      propertyId,
      assemblyId: assembly.id,
      heldOn: assembly.heldOn,
      ownerIds: owners.map(({ membershipId }) => membershipId),
    });
    const { calculation, ruleSource } = await this.assessor.assess(
      tenantId,
      request,
      manager,
    );
    const ownersMissing = owners.length ? [] : [NO_OWNERS];
    switch (calculation.kind) {
      case 'ASSESSED': {
        const { breakdown } = calculation;
        return {
          owners,
          assessment: ownersMissing.length
            ? { kind: 'BLOCKED', missing: ownersMissing }
            : {
                kind: 'ASSESSED',
                amount: breakdown.amount,
                equivalence: breakdown.equivalence,
                occurrence: breakdown.occurrence,
                precedents: breakdown.precedents.map(({ code }) => code),
                ruleSource,
              },
        };
      }
      case 'NON_PECUNIARY':
        return {
          owners,
          assessment: ownersMissing.length
            ? { kind: 'BLOCKED', missing: ownersMissing }
            : {
                kind: 'NON_PECUNIARY',
                measure: calculation.measure.description,
              },
        };
      case 'BLOCKED':
        return {
          owners,
          assessment: {
            kind: 'BLOCKED',
            missing: [...calculation.missing, ...ownersMissing],
          },
        };
    }
  }
}
