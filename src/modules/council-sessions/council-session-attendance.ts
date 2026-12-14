import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { hashToken } from '../../utils/crypto/secure-token';
import { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import {
  CouncilSessionAudit,
  type SessionActor,
} from './council-session-audit';
import { Tenant } from '../tenants/entities/tenant.entity';
import { Membership } from '../users/entities/membership.entity';
import { attendanceOpen } from './council-session-rules';
import type {
  InvitationAnswerResult,
  SessionInvitationPreview,
} from './council-sessions.views';
import type { AttendanceAnswerDto } from './dto/council-session.dto';
import { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import {
  CouncilSessionInvitee,
  InvitationResponse,
} from './entities/council-session-invitee.entity';
import {
  type CouncilSession,
  CouncilSessionStatus,
} from './entities/council-session.entity';
import { findCouncilSession } from './find-council-session';

export const ATTENDANCE_MESSAGES = {
  invalidLink: 'El enlace de la convocatoria no es válido.',
  cancelled: 'La sesión fue cancelada; ya no recibe respuestas.',
  closed:
    'La convocatoria ya no admite respuestas: la sesión ya se realizó o su acta está en trámite.',
  notInvited: 'No estás convocado a esta sesión.',
} as const;

/**
 * Respuestas de asistencia a una sesión convocada: desde el enlace del correo
 * (público) o desde la sesión iniciada del consejero. La respuesta se puede
 * cambiar hasta la hora de la sesión y cada cambio queda auditado.
 */
@Injectable()
export class CouncilSessionAttendance {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: CouncilSessionAudit,
  ) {}

  async preview(token: string): Promise<SessionInvitationPreview> {
    const manager = this.dataSource.manager;
    const invitee = await this.inviteeByToken(manager, token);
    const session = await findCouncilSession(
      manager,
      invitee.tenantId,
      invitee.sessionId,
    );
    assertOpenByLink(session);
    const [convocation, tenant] = await Promise.all([
      manager
        .getRepository(CouncilSessionConvocation)
        .findOneByOrFail({ sessionId: session.id }),
      manager.getRepository(Tenant).findOneByOrFail({ id: invitee.tenantId }),
    ]);
    return {
      tenantName: tenant.name,
      memberName: invitee.memberName,
      kind: session.kind,
      heldAt: session.heldAt,
      modality: convocation.modality,
      location: convocation.location,
      meetingUrl: convocation.meetingUrl,
      purpose: convocation.purpose,
      response: invitee.response,
      comment: invitee.comment,
      respondedAt: invitee.respondedAt,
    };
  }

  respondByToken(
    token: string,
    answer: AttendanceAnswerDto,
    meta: RequestMeta,
  ): Promise<InvitationAnswerResult> {
    return this.dataSource.transaction(async (manager) => {
      const found = await this.inviteeByToken(manager, token);
      const session = await findCouncilSession(
        manager,
        found.tenantId,
        found.sessionId,
        true,
      );
      assertOpenByLink(session);
      const invitee = await this.lockInvitee(manager, found.id);
      const actorUserId = await userIdOf(manager, invitee.membershipId);
      return this.answer(manager, invitee, answer, { actorUserId, meta });
    });
  }

  /** El consejero responde su propia convocatoria (la membresía sale de la sesión). */
  respondAsMember(
    tenantId: string,
    sessionId: string,
    membershipId: string,
    answer: AttendanceAnswerDto,
    actor: AuditActor,
  ): Promise<InvitationAnswerResult> {
    return this.dataSource.transaction(async (manager) => {
      const session = await findCouncilSession(
        manager,
        tenantId,
        sessionId,
        true,
      );
      const invitee = await manager
        .getRepository(CouncilSessionInvitee)
        .findOne({
          where: { tenantId, sessionId, membershipId },
          lock: { mode: 'pessimistic_write' },
        });
      if (!invitee) throw new NotFoundException(ATTENDANCE_MESSAGES.notInvited);
      if (!attendanceOpen(session)) {
        throw new ConflictException(closedMessage(session));
      }
      return this.answer(manager, invitee, answer, actor);
    });
  }

  private async answer(
    manager: EntityManager,
    invitee: CouncilSessionInvitee,
    { response, comment }: AttendanceAnswerDto,
    actor: SessionActor,
  ): Promise<InvitationAnswerResult> {
    const previous = { response: invitee.response, comment: invitee.comment };
    const respondedAt = new Date();
    Object.assign(invitee, {
      response: response as InvitationResponse,
      comment: comment ?? null,
      respondedAt,
    });
    await manager.getRepository(CouncilSessionInvitee).save(invitee);
    await this.audit.record(
      manager,
      actor,
      { tenantId: invitee.tenantId, id: invitee.sessionId },
      {
        action: AuditAction.CouncilSessionInvitationAnswered,
        previousValues: previous,
        newValues: {
          inviteeId: invitee.id,
          memberName: invitee.memberName,
          response: invitee.response,
          comment: invitee.comment,
        },
      },
    );
    return { response: invitee.response, respondedAt };
  }

  private async inviteeByToken(
    manager: EntityManager,
    token: string,
  ): Promise<CouncilSessionInvitee> {
    const invitee = await manager
      .getRepository(CouncilSessionInvitee)
      .findOneBy({ tokenHash: hashToken(token) });
    if (!invitee)
      throw new BadRequestException(ATTENDANCE_MESSAGES.invalidLink);
    return invitee;
  }

  private lockInvitee(
    manager: EntityManager,
    id: string,
  ): Promise<CouncilSessionInvitee> {
    return manager.getRepository(CouncilSessionInvitee).findOneOrFail({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }
}

const closedMessage = (session: CouncilSession): string =>
  session.status === CouncilSessionStatus.Cancelled
    ? ATTENDANCE_MESSAGES.cancelled
    : ATTENDANCE_MESSAGES.closed;

/** Un enlace que ya no admite respuestas es un enlace inválido (400), con su motivo. */
function assertOpenByLink(session: CouncilSession): void {
  if (!attendanceOpen(session)) {
    throw new BadRequestException(closedMessage(session));
  }
}

async function userIdOf(
  manager: EntityManager,
  membershipId: string | null,
): Promise<string | null> {
  if (!membershipId) return null;
  const membership = await manager
    .getRepository(Membership)
    .findOneBy({ id: membershipId });
  return membership?.userId ?? null;
}
