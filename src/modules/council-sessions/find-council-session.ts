import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { CouncilSession } from './entities/council-session.entity';

export const COUNCIL_SESSION_NOT_FOUND =
  'La sesión del consejo no existe en este conjunto.';

/** Sesión del conjunto (404 si es de otro); con `lockForUpdate`, bloquea su fila. */
export async function findCouncilSession(
  manager: EntityManager,
  tenantId: string,
  id: string,
  lockForUpdate = false,
): Promise<CouncilSession> {
  const session = await manager.getRepository(CouncilSession).findOne({
    where: { tenantId, id },
    ...(lockForUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
  if (!session) throw new NotFoundException(COUNCIL_SESSION_NOT_FOUND);
  return session;
}
