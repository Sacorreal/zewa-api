import type {
  DataSource,
  EntityManager,
  EntityTarget,
  FindOptionsWhere,
} from 'typeorm';
import { LessThan } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import {
  AgentRunStatus,
  staleRunCutoff,
} from '../ai-context/agent-kit/agent-run';
import type { FineAgentRun } from './entities/fine-agent-run.entity';
import { STALE_RUN_REASON } from './fine-assessment.views';

/** Libera el cupo de ejecuciones huérfanas (p. ej. tras un reinicio). */
export async function failStaleRuns<E extends FineAgentRun>(
  manager: EntityManager,
  entity: EntityTarget<E>,
  where: FindOptionsWhere<E>,
): Promise<void> {
  await manager.getRepository(entity).update(
    {
      ...where,
      status: AgentRunStatus.Running,
      createdAt: LessThan(staleRunCutoff()),
    },
    {
      status: AgentRunStatus.Failed,
      failureReason: STALE_RUN_REASON,
      completedAt: new Date(),
    } as unknown as QueryDeepPartialEntity<E>,
  );
}

/**
 * Cierra una ejecución `RUNNING` y, solo si este proceso la cerró, deja la
 * auditoría en la misma transacción (otra ejecución pudo liberarla antes).
 * Devuelve si este proceso la cerró.
 */
export async function finishRun<E extends FineAgentRun>(
  dataSource: DataSource,
  entity: EntityTarget<E>,
  run: E,
  values: QueryDeepPartialEntity<E>,
  audit: (manager: EntityManager) => Promise<void>,
): Promise<boolean> {
  return dataSource.transaction(async (manager) => {
    const updated = await manager
      .getRepository(entity)
      .update(
        { id: run.id, status: AgentRunStatus.Running } as FindOptionsWhere<E>,
        { ...values, completedAt: new Date() },
      );
    if (!updated.affected) return false;
    await audit(manager);
    return true;
  });
}

/** Columnas de una ejecución terminada con éxito. */
export const completedRunValues = (result: {
  sources: FineAgentRun['sources'];
  provider: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}) => ({
  status: AgentRunStatus.Completed,
  sources: result.sources,
  provider: result.provider,
  model: result.model,
  inputTokens: result.usage.inputTokens,
  outputTokens: result.usage.outputTokens,
});

/** Actor de la auditoría cuando el agente termina fuera de la petición HTTP. */
export const backgroundActor = (requestedById: string) => ({
  actorUserId: requestedById,
  meta: { ipAddress: null, userAgent: null },
});
