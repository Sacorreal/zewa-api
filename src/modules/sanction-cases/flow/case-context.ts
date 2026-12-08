import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FineAssessment } from '../../fine-assessment/entities/fine-assessment.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { SanctionCaseFile } from '../entities/sanction-case-file.entity';

/** Proceso con su expediente, conjunto y tasación fijada. */
export interface CaseContext {
  process: SanctionProcess;
  caseFile: SanctionCaseFile;
  tenant: Tenant;
  assessment: FineAssessment | null;
}

/**
 * Carga el expediente de un proceso del conjunto. Con `lock`, bloquea el
 * proceso (`FOR UPDATE`) para que dos acciones no se crucen. 404 si no es del
 * conjunto; 409 si el proceso no se abrió con un flujo (no tiene expediente).
 */
export async function loadCase(
  manager: EntityManager,
  tenantId: string,
  processId: string,
  lock = false,
): Promise<CaseContext> {
  const process = await manager.getRepository(SanctionProcess).findOne({
    where: { id: processId, tenantId },
    ...(lock && { lock: { mode: 'pessimistic_write' as const } }),
  });
  if (!process) throw new NotFoundException('Proceso no encontrado.');
  const caseFile = await manager
    .getRepository(SanctionCaseFile)
    .findOneBy({ sanctionProcessId: process.id, tenantId });
  if (!caseFile) {
    throw new ConflictException(
      'El proceso no tiene expediente: no se abrió desde un flujo.',
    );
  }
  const [tenant, assessment] = await Promise.all([
    manager.getRepository(Tenant).findOneByOrFail({ id: tenantId }),
    manager
      .getRepository(FineAssessment)
      .findOneBy({ sanctionProcessId: process.id, tenantId }),
  ]);
  return { process, caseFile, tenant, assessment };
}

/** Actualiza los datos del expediente que fija un acto (fechas, números...). */
export async function updateCaseFile(
  manager: EntityManager,
  { caseFile }: Pick<CaseContext, 'caseFile'>,
  changes: Partial<SanctionCaseFile>,
): Promise<void> {
  await manager.getRepository(SanctionCaseFile).update(
    {
      sanctionProcessId: caseFile.sanctionProcessId,
      tenantId: caseFile.tenantId,
    },
    changes,
  );
  Object.assign(caseFile, changes);
}
