import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { Assembly, AssemblyStatus } from './entities/assembly.entity';

const CLOSED_MESSAGE = 'El expediente de la asamblea está cerrado.';

export function assertOpen(assembly: Assembly): void {
  if (assembly.status === AssemblyStatus.Closed) {
    throw new ConflictException(CLOSED_MESSAGE);
  }
}

export function assertClosable(assembly: Assembly): void {
  assertOpen(assembly);
  if (assembly.status === AssemblyStatus.Draft) {
    throw new ConflictException(
      'Carga los documentos de la asamblea antes de cerrar el expediente.',
    );
  }
}

/** El primer archivo verificado (documento o poder) pasa la asamblea a «en carga». */
export async function startLoading(
  manager: EntityManager,
  assembly: Assembly,
): Promise<boolean> {
  if (assembly.status !== AssemblyStatus.Draft) return false;
  await manager
    .getRepository(Assembly)
    .update(assembly.id, { status: AssemblyStatus.InProgress });
  return true;
}

export type AssemblyAuditEntry = Pick<
  Parameters<AuditService['record']>[0],
  'action' | 'previousValues' | 'newValues'
>;

/** Auditoría de la asamblea, dentro de la transacción del cambio. */
@Injectable()
export class AssemblyAudit {
  constructor(private readonly audit: AuditService) {}

  record(
    manager: EntityManager,
    { actorUserId, meta }: AuditActor,
    assembly: Assembly,
    entry: AssemblyAuditEntry,
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId: assembly.tenantId,
        entityType: AuditEntityType.Assembly,
        entityId: assembly.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}
