import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FineClassificationService } from '../fine-assessment/classification/fine-classification.service';
import type { CaseContext } from '../sanction-cases/flow/case-context';
import type { TemplateValues } from '../sanction-documents/template-variables';
import { pscActValues } from './psc-act-facts';
import { findPscIncidentOrFail } from './psc-incidents';

/**
 * Variables propias del expediente PSC que el motor suma a cada acto y
 * correo (`SanctionFlowPolicy.caseValues`): el hecho con modo, tiempo y lugar,
 * las pruebas y la calificación. Los antecedentes salen del desglose de la
 * tasación fijada, así la citación y la resolución muestran lo mismo (CA-04).
 */
@Injectable()
export class PscCaseValues {
  constructor(private readonly classifications: FineClassificationService) {}

  async of(
    manager: EntityManager,
    { process, assessment }: CaseContext,
  ): Promise<TemplateValues> {
    const incident = await findPscIncidentOrFail(
      manager,
      process.tenantId,
      process.id,
    );
    if (!assessment) return pscActValues(manager, incident, null);
    const confirmation = await this.classifications.confirmationOf(
      process.tenantId,
      process.id,
      manager,
    );
    return pscActValues(manager, incident, {
      rule: assessment.rule,
      modifierKeys: confirmation?.modifierKeys ?? [],
      precedents: assessment.breakdown.precedents,
    });
  }
}
