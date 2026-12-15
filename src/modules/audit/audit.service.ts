import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, EntityManager, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { chunked } from '../../utils/chunked';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { AuditAction, AuditEntityType } from './audit-action';
import { AuditLog, type AuditValues } from './entities/audit-log.entity';

export interface AuditEntry {
  actorUserId: string | null;
  tenantId?: string | null;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string | null;
  previousValues?: AuditValues | null;
  newValues?: AuditValues | null;
  meta?: RequestMeta;
}

const DEFAULT_HISTORY_LIMIT = 50;

function toAuditRow(entry: AuditEntry): DeepPartial<AuditLog> {
  return {
    actorUserId: entry.actorUserId,
    tenantId: entry.tenantId ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    previousValues: entry.previousValues ?? null,
    newValues: entry.newValues ?? null,
    ipAddress: entry.meta?.ipAddress ?? null,
    userAgent: entry.meta?.userAgent ?? null,
  };
}

/**
 * Registro de operaciones sensibles. Nunca recibe contraseñas ni tokens:
 * quien audita decide qué valores son seguros de guardar.
 */
@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogs: Repository<AuditLog>,
  ) {}

  /** Con `manager`, el registro participa en la transacción en curso. */
  async record(entry: AuditEntry, manager?: EntityManager): Promise<void> {
    const repository = this.repositoryFor(manager);
    await repository.save(repository.create(toAuditRow(entry)));
  }

  /** Varios registros en pocas sentencias (cargas masivas), en el mismo orden. */
  async recordMany(
    entries: readonly AuditEntry[],
    manager?: EntityManager,
  ): Promise<void> {
    const repository = this.repositoryFor(manager);
    const rows = entries.map((entry) => repository.create(toAuditRow(entry)));
    for (const chunk of chunked(rows)) {
      await repository.insert(chunk as QueryDeepPartialEntity<AuditLog>[]);
    }
  }

  private repositoryFor(manager?: EntityManager): Repository<AuditLog> {
    return manager?.getRepository(AuditLog) ?? this.auditLogs;
  }

  findTenantHistory(
    tenantId: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<AuditLog[]> {
    return this.auditLogs.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }
}
