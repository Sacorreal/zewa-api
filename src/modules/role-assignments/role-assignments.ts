import { ConflictException, Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { EventBusService } from '../../shared/events';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { chunked } from '../../utils/chunked';
import { todayInColombia } from '../../utils/colombia-date';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { type AuditEntry, AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import {
  ACTIVE_ROLE_ASSIGNMENT_UNIQUE,
  MembershipRole,
  type MembershipRoleName,
  RoleAssignmentStatus,
} from '../users/entities/membership-role.entity';
import { Membership } from '../users/entities/membership.entity';
import { isCurrent } from '../users/role-assignment-rules';

/** Quién asigna o revoca: `null` cuando lo hace el sistema. */
export interface AssignmentActor {
  actorUserId: string | null;
  meta?: RequestMeta;
}

export interface RoleGrant {
  membershipId: string;
  role: MembershipRoleName;
  /** Por defecto, hoy en Colombia. */
  startsOn?: string;
  endsOn?: string | null;
  notes?: string | null;
}

export interface PeriodChange {
  startsOn?: string;
  endsOn?: string | null;
  notes?: string | null;
}

export const ROLE_ALREADY_ASSIGNED =
  'La persona ya tiene ese rol vigente o programado en el conjunto.';

/**
 * Única ruta de escritura de las asignaciones de roles (censo, consejo,
 * apoderados y asignación manual). Cada cambio se audita en la misma
 * transacción con el usuario afectado, el rol y los valores anterior y
 * nuevo. Nunca borra: revocar deja la asignación en el historial.
 */
@Injectable()
export class RoleAssignments {
  constructor(
    private readonly audit: AuditService,
    private readonly eventBus: EventBusService,
  ) {}

  /**
   * Anuncia un rol otorgado. Quien otorga lo llama **después** del commit de
   * su transacción, para que los consumidores lean el rol ya guardado.
   */
  announceGranted(
    tenantId: string,
    {
      membershipId,
      role,
      startsOn,
    }: Pick<MembershipRole, 'membershipId' | 'role' | 'startsOn'>,
  ): void {
    this.eventBus.emit('role-assignment.granted', {
      tenantId,
      membershipId,
      role,
      startsOn,
    });
  }

  /** Asignación vigente o programada (no vencida) del rol, si existe. */
  async findCurrent(
    membershipId: string,
    role: MembershipRoleName,
    manager: EntityManager,
  ): Promise<MembershipRole | null> {
    const active = await this.findActive(membershipId, role, manager);
    return active && isCurrent(active) ? active : null;
  }

  /**
   * Otorga el rol con la vigencia indicada. Si la persona ya lo tiene
   * vigente o programado responde 409; si lo tenía vencido, cierra esa
   * asignación (queda en el historial) y crea la nueva.
   */
  async grant(
    tenantId: string,
    grant: RoleGrant,
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<MembershipRole> {
    const active = await this.findActive(
      grant.membershipId,
      grant.role,
      manager,
    );
    if (active && isCurrent(active)) {
      throw new ConflictException(ROLE_ALREADY_ASSIGNED);
    }
    if (active) {
      await this.close(
        tenantId,
        active,
        'Vencida; reemplazada por una nueva asignación.',
        actor,
        manager,
      );
    }

    const repository = manager.getRepository(MembershipRole);
    const assignment = await this.translateConflict(() =>
      repository.save(
        repository.create({
          membershipId: grant.membershipId,
          role: grant.role,
          startsOn: grant.startsOn ?? todayInColombia(),
          endsOn: grant.endsOn ?? null,
          notes: grant.notes ?? null,
          assignedById: actor.actorUserId,
        }),
      ),
    );
    await this.record(manager, tenantId, actor, {
      action: AuditAction.RoleAssigned,
      assignment,
      newValues: periodValues(assignment),
    });
    return assignment;
  }

  /**
   * Otorga roles permanentes que falten (idempotente). Lo usa la carga del
   * censo: solo audita las asignaciones que de verdad se crean.
   */
  async grantMany(
    tenantId: string,
    grants: readonly { membershipId: string; role: MembershipRoleName }[],
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<void> {
    const startsOn = todayInColombia();
    const created: Pick<
      MembershipRole,
      'id' | 'membershipId' | 'role' | 'startsOn' | 'endsOn' | 'notes'
    >[] = [];
    for (const chunk of chunked(grants)) {
      const result = await manager
        .getRepository(MembershipRole)
        .createQueryBuilder()
        .insert()
        .values(
          chunk.map(({ membershipId, role }) => ({
            membershipId,
            role,
            startsOn,
            assignedById: actor.actorUserId,
          })),
        )
        .orIgnore()
        .returning(['id', 'membership_id', 'role'])
        .execute();
      for (const row of result.raw as RawAssignment[]) {
        created.push({
          id: row.id,
          membershipId: row.membership_id,
          role: row.role,
          startsOn,
          endsOn: null,
          notes: null,
        });
      }
    }
    const userIds = await userIdsOf(
      manager,
      created.map(({ membershipId }) => membershipId),
    );
    await this.audit.recordMany(
      created.map((assignment) =>
        assignmentAuditEntry(tenantId, actor, {
          action: AuditAction.RoleAssigned,
          assignment,
          userId: userIds.get(assignment.membershipId) ?? null,
          newValues: periodValues(assignment),
        }),
      ),
      manager,
    );
  }

  /** Cambia la vigencia o las notas de una asignación activa. */
  async changePeriod(
    tenantId: string,
    assignment: MembershipRole,
    change: PeriodChange,
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<MembershipRole> {
    const previous = periodValues(assignment);
    Object.assign(assignment, change);
    await manager.getRepository(MembershipRole).save(assignment);
    await this.record(manager, tenantId, actor, {
      action: AuditAction.RoleAssignmentUpdated,
      assignment,
      previousValues: previous,
      newValues: periodValues(assignment),
    });
    return assignment;
  }

  /** Revoca una asignación activa con su motivo; las demás no se tocan (RF-03). */
  revoke(
    tenantId: string,
    assignment: MembershipRole,
    reason: string,
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<void> {
    return this.close(tenantId, assignment, reason, actor, manager);
  }

  /** Revoca el rol si está activo (lo usan los módulos que lo gestionan). */
  async revokeRole(
    tenantId: string,
    membershipId: string,
    role: MembershipRoleName,
    reason: string,
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<void> {
    const active = await this.findActive(membershipId, role, manager);
    if (active) await this.close(tenantId, active, reason, actor, manager);
  }

  private findActive(
    membershipId: string,
    role: MembershipRoleName,
    manager: EntityManager,
  ): Promise<MembershipRole | null> {
    return manager.getRepository(MembershipRole).findOne({
      where: { membershipId, role, status: RoleAssignmentStatus.Active },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async close(
    tenantId: string,
    assignment: MembershipRole,
    reason: string,
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<void> {
    const previous = { status: assignment.status };
    Object.assign(assignment, {
      status: RoleAssignmentStatus.Revoked,
      revokedAt: new Date(),
      revokedById: actor.actorUserId,
      revocationReason: reason,
    });
    await manager.getRepository(MembershipRole).save(assignment);
    await this.record(manager, tenantId, actor, {
      action: AuditAction.RoleRevoked,
      assignment,
      previousValues: previous,
      newValues: { status: assignment.status, reason },
    });
  }

  private async translateConflict<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error, ACTIVE_ROLE_ASSIGNMENT_UNIQUE)) {
        throw new ConflictException(ROLE_ALREADY_ASSIGNED);
      }
      throw error;
    }
  }

  private async record(
    manager: EntityManager,
    tenantId: string,
    actor: AssignmentActor,
    entry: AssignmentAuditFacts & { userId?: string | null },
  ): Promise<void> {
    const { assignment } = entry;
    const userId =
      entry.userId !== undefined
        ? entry.userId
        : ((await userIdsOf(manager, [assignment.membershipId])).get(
            assignment.membershipId,
          ) ?? null);
    await this.audit.record(
      assignmentAuditEntry(tenantId, actor, { ...entry, userId }),
      manager,
    );
  }
}

interface AssignmentAuditFacts {
  action: AuditAction;
  assignment: Pick<MembershipRole, 'id' | 'membershipId' | 'role'>;
  previousValues?: AuditValues;
  newValues?: AuditValues;
}

function assignmentAuditEntry(
  tenantId: string,
  { actorUserId, meta }: AssignmentActor,
  entry: AssignmentAuditFacts & { userId: string | null },
): AuditEntry {
  const { assignment } = entry;
  return {
    actorUserId,
    tenantId,
    action: entry.action,
    entityType: AuditEntityType.RoleAssignment,
    entityId: assignment.id,
    previousValues: entry.previousValues ?? null,
    newValues: {
      userId: entry.userId,
      membershipId: assignment.membershipId,
      role: assignment.role,
      ...entry.newValues,
    },
    meta,
  };
}

interface RawAssignment {
  id: string;
  membership_id: string;
  role: MembershipRoleName;
}

const periodValues = ({
  startsOn,
  endsOn,
  notes,
}: Pick<MembershipRole, 'startsOn' | 'endsOn' | 'notes'>): AuditValues => ({
  startsOn,
  endsOn,
  notes,
});

async function userIdsOf(
  manager: EntityManager,
  membershipIds: readonly string[],
): Promise<Map<string, string>> {
  if (membershipIds.length === 0) return new Map();
  const memberships = await manager.getRepository(Membership).find({
    select: { id: true, userId: true },
    where: { id: In([...new Set(membershipIds)]) },
  });
  return new Map(memberships.map(({ id, userId }) => [id, userId]));
}
