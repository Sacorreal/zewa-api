import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import { InvitationAudience } from '../invitations/entities/invitation.entity';
import {
  type InvitationDispatch,
  InvitationsService,
} from '../invitations/invitations.service';
import { Tenant } from '../tenants/entities/tenant.entity';
import { Membership } from '../users/entities/membership.entity';
import type { User } from '../users/entities/user.entity';
import { activationBlocker, hasActiveAccount } from './council-member-account';
import { CouncilQueryService } from './council-query.service';
import type { CouncilMemberView } from './council.views';
import {
  CouncilMember,
  CouncilMemberStatus,
} from './entities/council-member.entity';

/** Quién pide la activación: el administrador o, al aceptar, el propio consejero. */
export interface ActivationActor {
  actorUserId: string | null;
  meta: RequestMeta;
}

interface MemberAccount {
  membership: Membership;
  user: User;
}

export interface PendingActivationsResult {
  sent: number;
}

const ACTIVATION_MESSAGES = {
  notActive:
    'Solo se activa la cuenta de quienes ya aceptaron el nombramiento en el consejo.',
  unlinked: 'El nombramiento ya no está vinculado a una persona del censo.',
  alreadyActive: 'La persona ya tiene su cuenta activa.',
} as const;

/**
 * Único que emite las activaciones de cuenta de los consejeros, sobre las
 * invitaciones de un solo uso (`audience = MEMBER`): el correo sale a nombre
 * del conjunto y la activación lleva al acceso de residentes.
 */
@Injectable()
export class CouncilMemberActivation {
  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: CouncilQueryService,
    private readonly invitations: InvitationsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Emite la activación si la persona aún no tiene cuenta y puede tenerla;
   * si no, devuelve `null` sin fallar (lo usan la aceptación y el envío masivo).
   */
  async issueIfNeeded(
    manager: EntityManager,
    member: CouncilMember,
    actor: ActivationActor,
  ): Promise<InvitationDispatch | null> {
    const account = await this.accountOf(manager, member);
    if (
      !account ||
      hasActiveAccount(account.user, account.membership) ||
      activationBlocker(account.user, account.membership)
    ) {
      return null;
    }
    return this.issue(manager, member, account, actor);
  }

  /** Correos después del commit, sin esperar su envío. */
  announce(dispatches: readonly (InvitationDispatch | null)[]): void {
    for (const dispatch of dispatches) {
      if (dispatch) this.invitations.announce(dispatch);
    }
  }

  /** Envío (o reenvío) a un consejero en firme: invalida el enlace anterior. */
  async send(
    tenantId: string,
    id: string,
    actor: ActivationActor,
  ): Promise<CouncilMemberView> {
    const dispatch = await this.dataSource.transaction(async (manager) => {
      const member = await this.queries.findOrFail(tenantId, id, manager, true);
      if (member.status !== CouncilMemberStatus.Active) {
        throw new ConflictException(ACTIVATION_MESSAGES.notActive);
      }
      const account = await this.accountOf(manager, member);
      if (!account) throw new ConflictException(ACTIVATION_MESSAGES.unlinked);
      if (hasActiveAccount(account.user, account.membership)) {
        throw new ConflictException(ACTIVATION_MESSAGES.alreadyActive);
      }
      const blocker = activationBlocker(account.user, account.membership);
      if (blocker) throw new ConflictException(blocker);
      return this.issue(manager, member, account, actor);
    });
    await this.invitations.dispatch(dispatch);
    return this.queries.view(tenantId, id);
  }

  /** A todos los consejeros en firme que aún no tienen cuenta. */
  async sendPending(
    tenantId: string,
    actor: ActivationActor,
  ): Promise<PendingActivationsResult> {
    const dispatches = await this.dataSource.transaction(async (manager) => {
      const members = await manager.getRepository(CouncilMember).find({
        where: { tenantId, status: CouncilMemberStatus.Active },
        lock: { mode: 'pessimistic_write' },
      });
      const issued: InvitationDispatch[] = [];
      for (const member of members) {
        const dispatch = await this.issueIfNeeded(manager, member, actor);
        if (dispatch) issued.push(dispatch);
      }
      return issued;
    });
    this.announce(dispatches);
    return { sent: dispatches.length };
  }

  private async accountOf(
    manager: EntityManager,
    { membershipId }: CouncilMember,
  ): Promise<MemberAccount | null> {
    if (!membershipId) return null;
    const membership = await manager.getRepository(Membership).findOne({
      where: { id: membershipId },
      relations: { user: true },
    });
    return membership?.user ? { membership, user: membership.user } : null;
  }

  private async issue(
    manager: EntityManager,
    member: CouncilMember,
    { membership, user }: MemberAccount,
    { actorUserId, meta }: ActivationActor,
  ): Promise<InvitationDispatch> {
    await this.invitations.revokePending(membership.id, manager);
    const issued = await this.invitations.issue(
      {
        userId: user.id,
        membershipId: membership.id,
        audience: InvitationAudience.Member,
      },
      manager,
    );
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: member.tenantId });
    await this.audit.record(
      {
        actorUserId,
        tenantId: member.tenantId,
        action: AuditAction.CouncilMemberActivationSent,
        entityType: AuditEntityType.CouncilMember,
        entityId: member.id,
        newValues: {
          invitationId: issued.invitation.id,
          expiresAt: issued.invitation.expiresAt.toISOString(),
        },
        meta,
      },
      manager,
    );
    return {
      ...issued,
      tenantId: member.tenantId,
      clientName: tenant.name,
      email: user.email,
      recipientName: member.memberName,
    };
  }
}
