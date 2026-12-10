import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  type SanctionProcess,
  SanctionProcessStatus,
} from '../sanction-processes/entities/sanction-process.entity';
import { PscIncident } from './entities/psc-incident.entity';

export const PSC_CASE_NOT_FOUND = 'El proceso de convivencia no existe.';
export const PSC_NOT_EDITABLE =
  'El hecho solo se edita mientras el proceso está en registro.';

/** Hecho del proceso PSC del conjunto, con su proceso; `null` si no lo es. */
export function findPscIncident(
  manager: EntityManager,
  tenantId: string,
  processId: string,
): Promise<PscIncident | null> {
  return manager.getRepository(PscIncident).findOne({
    where: { tenantId, sanctionProcessId: processId },
    relations: { sanctionProcess: { property: true } },
  });
}

export async function findPscIncidentOrFail(
  manager: EntityManager,
  tenantId: string,
  processId: string,
): Promise<PscIncident> {
  const incident = await findPscIncident(manager, tenantId, processId);
  if (!incident) throw new NotFoundException(PSC_CASE_NOT_FOUND);
  return incident;
}

export const isRegistered = (process: Pick<SanctionProcess, 'status'>) =>
  process.status === SanctionProcessStatus.Registered;

/** 409 si el proceso ya salió de REGISTRO. */
export function assertRegistered(
  process: Pick<SanctionProcess, 'status'>,
  message: string = PSC_NOT_EDITABLE,
) {
  if (!isRegistered(process)) throw new ConflictException(message);
}
