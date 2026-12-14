import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { type AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';

/** Quién cambia la sesión: un consejero o, desde un enlace, el dueño del enlace (si sigue en el censo). */
export interface SessionActor {
  actorUserId: string | null;
  meta: RequestMeta;
}

export interface SessionAuditEntry {
  action: AuditAction;
  previousValues?: AuditValues;
  newValues?: AuditValues;
}

/**
 * Auditoría de una sesión del Consejo (entidad `COUNCIL_SESSION`), dentro de
 * la transacción del cambio. De ella sale el historial del detalle.
 */
@Injectable()
export class CouncilSessionAudit {
  constructor(private readonly audit: AuditService) {}

  record(
    manager: EntityManager,
    { actorUserId, meta }: SessionActor,
    session: { tenantId: string; id: string },
    entry: SessionAuditEntry,
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId: session.tenantId,
        entityType: AuditEntityType.CouncilSession,
        entityId: session.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}
