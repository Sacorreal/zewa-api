import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { CouncilQueryService } from '../council/council-query.service';
import { CouncilSessionAudit } from './council-session-audit';
import {
  CouncilSessionNotices,
  type InviteeWithLink,
  newInvitationLink,
} from './council-session-notices';
import { acceptsAttendance, newSessionError } from './council-session-rules';
import type {
  ConvocationDto,
  CreateCouncilSessionDto,
} from './dto/council-session.dto';
import { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import {
  CouncilSessionInvitee,
  InvitationResponse,
} from './entities/council-session-invitee.entity';
import {
  CouncilSession,
  CouncilSessionStatus,
} from './entities/council-session.entity';
import { findCouncilSession } from './find-council-session';

const SESSION_MESSAGES = {
  noActiveMembers:
    'El consejo no tiene miembros que hayan aceptado su nombramiento: no hay a quién convocar.',
  notConvened: 'Solo una sesión convocada, antes del acta, admite esta acción.',
  inviteeNotFound: 'La persona no está convocada a esta sesión.',
  alreadyAnswered:
    'La persona ya respondió la convocatoria; no hay enlace que reenviar.',
  sessionPassed: 'La sesión ya se realizó; no se reenvían convocatorias.',
} as const;

/** Prefijo estable del UID de la invitación de calendario de cada sesión. */
const calendarUidOf = (sessionId: string) =>
  `council-session-${sessionId}@zewa`;

/**
 * Gestión de las sesiones del Consejo por sus miembros: crear (con o sin
 * convocatoria), reenviar la convocatoria y cancelar. Cada cambio se audita
 * en la transacción y los correos salen por el bus después del commit.
 */
@Injectable()
export class CouncilSessionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly council: CouncilQueryService,
    private readonly audit: CouncilSessionAudit,
    private readonly notices: CouncilSessionNotices,
  ) {}

  async create(
    tenantId: string,
    dto: CreateCouncilSessionDto,
    actor: AuditActor,
  ): Promise<{ id: string }> {
    const heldAt = new Date(dto.heldAt);
    const error = newSessionError({ ...dto, heldAt });
    if (error) throw new BadRequestException(error);

    const created = await this.dataSource.transaction(async (manager) => {
      const session = await manager.getRepository(CouncilSession).save(
        manager.getRepository(CouncilSession).create({
          tenantId,
          heldAt,
          kind: dto.kind,
          convened: dto.convene,
          status: dto.convene
            ? CouncilSessionStatus.Convened
            : CouncilSessionStatus.AwaitingMinutes,
          createdById: actor.actorUserId,
        }),
      );
      await this.audit.record(manager, actor, session, {
        action: AuditAction.CouncilSessionCreated,
        newValues: {
          heldAt: heldAt.toISOString(),
          kind: session.kind,
          convened: session.convened,
          status: session.status,
        },
      });
      const convocation = dto.convocation
        ? await this.convene(manager, session, dto.convocation, actor)
        : null;
      return { session, convocation };
    });

    if (created.convocation) {
      const { record, invitees } = created.convocation;
      this.notices.convened(created.session, record, invitees);
    }
    return { id: created.session.id };
  }

  /** Nuevo enlace (el anterior deja de servir) para quien aún no responde. */
  async resendInvitation(
    tenantId: string,
    sessionId: string,
    inviteeId: string,
    actor: AuditActor,
  ): Promise<void> {
    const sent = await this.dataSource.transaction(async (manager) => {
      const session = await this.lockConvened(manager, tenantId, sessionId);
      if (session.heldAt.getTime() <= Date.now()) {
        throw new ConflictException(SESSION_MESSAGES.sessionPassed);
      }
      const invitee = await manager
        .getRepository(CouncilSessionInvitee)
        .findOne({
          where: { tenantId, sessionId, id: inviteeId },
          lock: { mode: 'pessimistic_write' },
        });
      if (!invitee)
        throw new NotFoundException(SESSION_MESSAGES.inviteeNotFound);
      if (invitee.response !== InvitationResponse.Pending) {
        throw new ConflictException(SESSION_MESSAGES.alreadyAnswered);
      }
      const link = newInvitationLink(session);
      Object.assign(invitee, {
        tokenHash: link.tokenHash,
        tokenExpiresAt: link.expiresAt,
      });
      await manager.getRepository(CouncilSessionInvitee).save(invitee);
      await this.audit.record(manager, actor, session, {
        action: AuditAction.CouncilSessionInvitationResent,
        newValues: { inviteeId: invitee.id, memberName: invitee.memberName },
      });
      const convocation = await manager
        .getRepository(CouncilSessionConvocation)
        .findOneByOrFail({ sessionId });
      return { session, convocation, invitee, token: link.token };
    });
    this.notices.convened(sent.session, sent.convocation, [
      { invitee: sent.invitee, token: sent.token },
    ]);
  }

  /** Solo una sesión convocada se cancela; se avisa a cada convocado y se retira el evento. */
  async cancel(
    tenantId: string,
    sessionId: string,
    reason: string,
    actor: AuditActor,
  ): Promise<void> {
    const cancelled = await this.dataSource.transaction(async (manager) => {
      const session = await this.lockConvened(manager, tenantId, sessionId);
      Object.assign(session, {
        status: CouncilSessionStatus.Cancelled,
        cancellationReason: reason,
        cancelledAt: new Date(),
      });
      await manager.getRepository(CouncilSession).save(session);
      const invitees = await manager
        .getRepository(CouncilSessionInvitee)
        .find({ where: { tenantId, sessionId } });
      await manager
        .getRepository(CouncilSessionInvitee)
        .update(
          { tenantId, sessionId },
          { tokenHash: null, tokenExpiresAt: null },
        );
      await this.audit.record(manager, actor, session, {
        action: AuditAction.CouncilSessionCancelled,
        previousValues: { status: CouncilSessionStatus.Convened },
        newValues: { status: session.status, reason },
      });
      const convocation = await manager
        .getRepository(CouncilSessionConvocation)
        .findOneByOrFail({ sessionId });
      return { session, convocation, invitees };
    });
    this.notices.cancelled(
      cancelled.session,
      cancelled.convocation,
      cancelled.invitees,
    );
  }

  /** Guarda la convocatoria y un convocado (con su enlace) por miembro activo del consejo. */
  private async convene(
    manager: EntityManager,
    session: CouncilSession,
    dto: ConvocationDto,
    actor: AuditActor,
  ): Promise<{
    record: CouncilSessionConvocation;
    invitees: InviteeWithLink[];
  }> {
    const members = await this.council.activeMembers(session.tenantId, manager);
    if (!members.length) {
      throw new ConflictException(SESSION_MESSAGES.noActiveMembers);
    }
    const convocations = manager.getRepository(CouncilSessionConvocation);
    const record = await convocations.save(
      convocations.create({
        tenantId: session.tenantId,
        sessionId: session.id,
        modality: dto.modality,
        location: dto.location ?? null,
        meetingUrl: dto.meetingUrl ?? null,
        purpose: dto.purpose,
        calendarUid: calendarUidOf(session.id),
        sentAt: new Date(),
      }),
    );

    const repository = manager.getRepository(CouncilSessionInvitee);
    const invitees = await Promise.all(
      members.map(async (member) => {
        const link = newInvitationLink(session);
        const invitee = await repository.save(
          repository.create({
            tenantId: session.tenantId,
            sessionId: session.id,
            councilMemberId: member.id,
            membershipId: member.membershipId,
            memberName: member.memberName,
            memberEmail: member.memberEmail,
            response: InvitationResponse.Pending,
            tokenHash: link.tokenHash,
            tokenExpiresAt: link.expiresAt,
          }),
        );
        return { invitee, token: link.token };
      }),
    );

    await this.audit.record(manager, actor, session, {
      action: AuditAction.CouncilSessionConvened,
      newValues: {
        modality: record.modality,
        location: record.location,
        meetingUrl: record.meetingUrl,
        purpose: record.purpose,
        invitees: invitees.map(({ invitee }) => invitee.memberName),
      },
    });
    return { record, invitees };
  }

  private async lockConvened(
    manager: EntityManager,
    tenantId: string,
    sessionId: string,
  ): Promise<CouncilSession> {
    const session = await findCouncilSession(
      manager,
      tenantId,
      sessionId,
      true,
    );
    if (!acceptsAttendance(session)) {
      throw new ConflictException(SESSION_MESSAGES.notConvened);
    }
    return session;
  }
}
