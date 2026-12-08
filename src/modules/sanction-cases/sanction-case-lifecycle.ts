import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import {
  SanctionProcess,
  type SanctionProcessStatus,
} from '../sanction-processes/entities/sanction-process.entity';
import {
  assertTransition,
  type FlowAction,
  SanctionProcessAction,
} from '../sanction-processes/sanction-process-transitions';
import { SanctionProcessStatusChange } from './entities/sanction-process-status-change.entity';

/** `null`: la acción la ejecuta el sistema (temporizador o entrega de un correo). */
export type CaseActor = AuditActor | null;

/**
 * Único que cambia el estado de un expediente: valida la transición, deja el
 * historial y la auditoría en la misma transacción. El proceso debe venir
 * bloqueado (`lockProcess`) para que dos acciones no se crucen.
 */
@Injectable()
export class SanctionCaseLifecycle {
  constructor(private readonly audit: AuditService) {}

  /** Lee el proceso con `FOR UPDATE`; `null` si no es del conjunto. */
  lockProcess(
    manager: EntityManager,
    tenantId: string,
    processId: string,
  ): Promise<SanctionProcess | null> {
    return manager.getRepository(SanctionProcess).findOne({
      where: { id: processId, tenantId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async transition(
    manager: EntityManager,
    process: SanctionProcess,
    action: FlowAction,
    actor: CaseActor,
    reason: string | null = null,
  ): Promise<SanctionProcessStatus> {
    const to = assertTransition(action, process.status);
    await this.move(manager, process, to, action, actor, reason);
    return to;
  }

  /** Solo desarrollo: lleva el expediente a cualquier estado (auditado). */
  async override(
    manager: EntityManager,
    process: SanctionProcess,
    to: SanctionProcessStatus,
    actor: AuditActor,
    reason: string,
  ): Promise<void> {
    await this.move(
      manager,
      process,
      to,
      SanctionProcessAction.DevelopmentOverride,
      actor,
      reason,
    );
  }

  private async move(
    manager: EntityManager,
    process: SanctionProcess,
    to: SanctionProcessStatus,
    action: SanctionProcessAction,
    actor: CaseActor,
    reason: string | null,
  ): Promise<void> {
    const from = process.status;
    await manager
      .getRepository(SanctionProcess)
      .update({ id: process.id, tenantId: process.tenantId }, { status: to });
    process.status = to;

    await manager.getRepository(SanctionProcessStatusChange).insert({
      tenantId: process.tenantId,
      sanctionProcessId: process.id,
      fromStatus: from,
      toStatus: to,
      action,
      actorUserId: actor?.actorUserId ?? null,
      reason,
    });
    await this.audit.record(
      {
        actorUserId: actor?.actorUserId ?? null,
        tenantId: process.tenantId,
        action: AuditAction.SanctionProcessStatusChanged,
        entityType: AuditEntityType.SanctionProcess,
        entityId: process.id,
        previousValues: { status: from },
        newValues: { status: to, action, ...(reason && { reason }) },
        meta: actor?.meta,
      },
      manager,
    );
  }
}
