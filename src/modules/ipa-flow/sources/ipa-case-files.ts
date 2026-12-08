import type { EntityManager } from 'typeorm';
import { SanctionCaseFile } from '../../sanction-cases/entities/sanction-case-file.entity';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';

/** Expediente IPA del conjunto con su proceso y su asamblea; `null` si no es del tenant o no es IPA. */
export function findIpaCaseFile(
  manager: EntityManager,
  tenantId: string,
  processId: string,
): Promise<SanctionCaseFile | null> {
  return manager.getRepository(SanctionCaseFile).findOne({
    where: {
      tenantId,
      sanctionProcessId: processId,
      sanctionProcess: { type: SanctionProcessType.AssemblyParticipation },
    },
    relations: { sanctionProcess: true, assembly: true },
  });
}
