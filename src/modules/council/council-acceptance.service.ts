import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { hashToken } from '../../utils/crypto/secure-token';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import { RoleAssignments } from '../role-assignments/role-assignments';
import { locationSchemeOf } from '../tenants/entities/tenant.entity';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { Membership } from '../users/entities/membership.entity';
import { todayInColombia } from '../../utils/colombia-date';
import { CouncilMemberActivation } from './council-member-activation';
import {
  ACCEPTANCE_UNUSABLE_MESSAGES,
  acceptanceUnusableReason,
  displayStatus,
  memberValues,
} from './council-member-rules';
import type {
  CouncilAcceptancePreview,
  CouncilAcceptanceResult,
} from './council.views';
import {
  CouncilMember,
  CouncilMemberStatus,
} from './entities/council-member.entity';

export type CouncilAnswer = 'accept' | 'decline';

const ANSWERS: Record<
  CouncilAnswer,
  { status: CouncilMemberStatus; action: AuditAction }
> = {
  accept: {
    status: CouncilMemberStatus.Active,
    action: AuditAction.CouncilMemberAccepted,
  },
  decline: {
    status: CouncilMemberStatus.Declined,
    action: AuditAction.CouncilMemberDeclined,
  },
};

/**
 * Respuesta del propietario al nombramiento, desde el enlace del correo
 * (endpoint público). El enlace es de un solo uso: al responder se borra su hash.
 */
@Injectable()
export class CouncilAcceptanceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly roles: RoleAssignments,
    private readonly activation: CouncilMemberActivation,
  ) {}

  async preview(token: string): Promise<CouncilAcceptancePreview> {
    const member = await this.findUsable(token, this.dataSource.manager);
    const { tenant, property } = member;
    return {
      tenantName: tenant!.name,
      memberName: member.memberName,
      role: member.role,
      propertyLabel: formatUnitLocation(locationSchemeOf(tenant!), property!),
      expiresAt: member.tokenExpiresAt,
    };
  }

  /**
   * Con bloqueo de la fila: dos respuestas simultáneas no pueden prosperar.
   * Aceptar emite, en la misma transacción, la activación de la cuenta si la
   * persona aún no tiene una; el correo sale después del commit.
   */
  async respond(
    token: string,
    answer: CouncilAnswer,
    meta: RequestMeta,
  ): Promise<CouncilAcceptanceResult> {
    const { status, action } = ANSWERS[answer];
    const { result, activation } = await this.dataSource.transaction(
      async (manager) => {
        const member = await this.findUsable(token, manager, true);
        const previous = memberValues(member);
        const accepted = status === CouncilMemberStatus.Active;
        Object.assign(member, {
          status,
          tokenHash: null,
          respondedAt: new Date(),
          ...(accepted && !member.termStartsOn
            ? { termStartsOn: todayInColombia() }
            : {}),
        });
        await manager.getRepository(CouncilMember).save(member);
        const actorUserId = await memberUserId(manager, member);
        if (accepted)
          await this.grantCouncilRole(member, actorUserId, meta, manager);
        await this.audit.record(
          {
            actorUserId,
            tenantId: member.tenantId,
            action,
            entityType: AuditEntityType.CouncilMember,
            entityId: member.id,
            previousValues: previous,
            newValues: memberValues(member),
            meta,
          },
          manager,
        );
        const activation = accepted
          ? await this.activation.issueIfNeeded(manager, member, {
              actorUserId,
              meta,
            })
          : null;
        return { result: { status: displayStatus(member) }, activation };
      },
    );
    this.activation.announce([activation]);
    return result;
  }

  /**
   * Aceptar otorga el rol del consejo con el periodo del nombramiento. Si la
   * persona ya lo tenía (p. ej. aceptó un cambio de cargo), se conserva.
   */
  private async grantCouncilRole(
    member: CouncilMember,
    actorUserId: string | null,
    meta: RequestMeta,
    manager: EntityManager,
  ): Promise<void> {
    if (!member.membershipId) return;
    const role = MembershipRoleName.ConsejoAdministracion;
    const current = await this.roles.findCurrent(
      member.membershipId,
      role,
      manager,
    );
    if (current) return;
    await this.roles.grant(
      member.tenantId,
      {
        membershipId: member.membershipId,
        role,
        startsOn: member.termStartsOn ?? todayInColombia(),
        endsOn: member.termEndsOn,
      },
      { actorUserId, meta },
      manager,
    );
  }

  private async findUsable(
    token: string,
    manager: EntityManager,
    lockForUpdate = false,
  ): Promise<CouncilMember> {
    const repository = manager.getRepository(CouncilMember);
    const tokenHash = hashToken(token);
    const member = lockForUpdate
      ? await repository.findOne({
          where: { tokenHash },
          lock: { mode: 'pessimistic_write' },
        })
      : await repository.findOne({
          where: { tokenHash },
          relations: { tenant: true, property: true },
        });

    const reason = acceptanceUnusableReason(member);
    if (reason) {
      throw new BadRequestException(ACCEPTANCE_UNUSABLE_MESSAGES[reason]);
    }
    return member!;
  }
}

async function memberUserId(
  manager: EntityManager,
  { membershipId }: CouncilMember,
): Promise<string | null> {
  if (!membershipId) return null;
  const membership = await manager
    .getRepository(Membership)
    .findOneBy({ id: membershipId });
  return membership?.userId ?? null;
}
