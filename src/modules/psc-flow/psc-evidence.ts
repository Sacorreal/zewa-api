import type { EntityManager } from 'typeorm';
import { SanctionUploadStatus } from '../sanction-cases/entities/sanction-attachment.entity';
import { PscEvidence } from './entities/psc-evidence.entity';

/** Pruebas confirmadas del registro del hecho (`P1..`), en orden de carga. */
export function uploadedEvidenceOf(
  manager: EntityManager,
  tenantId: string,
  processId: string,
): Promise<PscEvidence[]> {
  return manager.getRepository(PscEvidence).find({
    where: {
      tenantId,
      sanctionProcessId: processId,
      attachment: { uploadStatus: SanctionUploadStatus.Uploaded },
    },
    relations: { attachment: true },
    order: { createdAt: 'ASC' },
  });
}
