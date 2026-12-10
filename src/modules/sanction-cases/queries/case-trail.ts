import type { EntityManager } from 'typeorm';
import {
  AuditLog,
  type AuditValues,
} from '../../audit/entities/audit-log.entity';
import type { SanctionProcessStatus } from '../../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessStatusChange } from '../entities/sanction-process-status-change.entity';

export interface CaseStatusChangeView {
  fromStatus: SanctionProcessStatus;
  toStatus: SanctionProcessStatus;
  action: string;
  actorUserId: string | null;
  reason: string | null;
  createdAt: Date;
}

export interface CaseAuditEntryView {
  id: string;
  action: string;
  actorUserId: string | null;
  previousValues: AuditValues | null;
  newValues: AuditValues | null;
  createdAt: Date;
}

export interface CaseTrailView {
  history: CaseStatusChangeView[];
  audit: CaseAuditEntryView[];
}

/** Historial de estados y auditoría de un expediente, en orden cronológico. */
export async function loadCaseTrail(
  manager: EntityManager,
  tenantId: string,
  processId: string,
): Promise<CaseTrailView> {
  const [history, audit] = await Promise.all([
    manager.getRepository(SanctionProcessStatusChange).find({
      where: { tenantId, sanctionProcessId: processId },
      order: { createdAt: 'ASC' },
    }),
    manager
      .getRepository(AuditLog)
      .createQueryBuilder('log')
      .where('log.tenantId = :tenantId', { tenantId })
      .andWhere(
        `(log.entityId = :processId OR log.newValues ->> 'sanctionProcessId' = :processId)`,
        { processId },
      )
      .orderBy('log.createdAt', 'ASC')
      .getMany(),
  ]);
  return {
    history: history.map((change) => ({
      fromStatus: change.fromStatus,
      toStatus: change.toStatus,
      action: change.action,
      actorUserId: change.actorUserId,
      reason: change.reason,
      createdAt: change.createdAt,
    })),
    audit: audit.map((log) => ({
      id: log.id,
      action: log.action,
      actorUserId: log.actorUserId,
      previousValues: log.previousValues,
      newValues: log.newValues,
      createdAt: log.createdAt,
    })),
  };
}
