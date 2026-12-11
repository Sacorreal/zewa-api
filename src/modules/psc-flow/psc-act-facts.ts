import { type EntityManager, In } from 'typeorm';
import type { CountedPrecedent } from '../fine-assessment/rules/fine-calculator';
import type { FineRule } from '../fine-assessment/rules/fine-rule';
import { SanctionCaseFile } from '../sanction-cases/entities/sanction-case-file.entity';
import { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import type { TemplateValues } from '../sanction-documents/template-variables';
import type { PscIncident } from './entities/psc-incident.entity';
import { uploadedEvidenceOf } from './psc-evidence';
import {
  describeInfringedRule,
  describeModifiers,
  describePrecedents,
  type PscEvidenceItem,
  pscIncidentValues,
  type PscPrecedentItem,
} from './psc-template-values';

/** Pruebas confirmadas del hecho tal como las lista [RELACION PRUEBAS]. */
export async function evidenceItemsOf(
  manager: EntityManager,
  incident: Pick<PscIncident, 'tenantId' | 'sanctionProcessId'>,
): Promise<PscEvidenceItem[]> {
  const evidence = await uploadedEvidenceOf(
    manager,
    incident.tenantId,
    incident.sanctionProcessId,
  );
  return evidence.map(({ kind, description, attachment }) => ({
    kind,
    description,
    fileName: attachment!.fileName,
  }));
}

/** Número y fecha de la resolución de cada antecedente, si su expediente la tiene. */
export async function precedentsWithResolution(
  manager: EntityManager,
  tenantId: string,
  precedents: readonly CountedPrecedent[],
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

/** [NUMERO EXPEDIENTE ANTERIOR] de una multa sucesiva, o `null`. */
export async function previousProcessCodeOf(
  manager: EntityManager,
  incident: Pick<PscIncident, 'tenantId' | 'previousProcessId'>,
): Promise<string | null> {
  if (!incident.previousProcessId) return null;
  const previous = await manager.getRepository(SanctionProcess).findOneBy({
    tenantId: incident.tenantId,
    id: incident.previousProcessId,
  });
  return previous?.code ?? null;
}

/** Calificación de la falta: conducta, modificadores confirmados y antecedentes contados. */
export interface PscQualification {
  rule: FineRule;
  modifierKeys: readonly string[];
  precedents: readonly CountedPrecedent[];
}

/**
 * Variables del hecho y de su calificación que comparten los actos PSC
 * ([MOTIVO], [RELACION PRUEBAS], [CONDUCTA], [NORMA INFRINGIDA],
 * [AGRAVANTES Y ATENUANTES], [ANTECEDENTES]...). Lee en serie: `manager`
 * puede ser el de una transacción.
 */
export async function pscActValues(
  manager: EntityManager,
  incident: PscIncident,
  qualification: PscQualification | null,
): Promise<TemplateValues> {
  const evidence = await evidenceItemsOf(manager, incident);
  const values = pscIncidentValues(incident, evidence);
  if (!qualification) return values;
  const { rule, modifierKeys } = qualification;
  const precedents = await precedentsWithResolution(
    manager,
    incident.tenantId,
    qualification.precedents,
  );
  return {
    ...values,
    conduct: rule.conduct?.name ?? rule.key,
    infringedRule: describeInfringedRule(rule),
    appliedModifiers: describeModifiers(rule, modifierKeys),
    precedentsSummary: describePrecedents(
      precedents,
      await previousProcessCodeOf(manager, incident),
    ),
  };
}
