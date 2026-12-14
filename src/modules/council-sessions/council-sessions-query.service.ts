import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { StorageService } from '../../shared/storage';
import { containsPattern } from '../../utils/like';
import { AuditEntityType } from '../audit/audit-action';
import { AuditLog } from '../audit/entities/audit-log.entity';
import { CouncilQueryService } from '../council/council-query.service';
import { MembershipsService } from '../users/memberships.service';
import { attendanceOpen, minutesUploadError } from './council-session-rules';
import {
  type ConvocationRecipientView,
  type CouncilSessionDetailView,
  type CouncilSessionSummaryView,
  type MinutesView,
  toConvocationView,
  toInviteeView,
  toSessionSummaryView,
} from './council-sessions.views';
import type { ListCouncilSessionsQueryDto } from './dto/council-session.dto';
import { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
import { CouncilSession } from './entities/council-session.entity';
import { findCouncilSession } from './find-council-session';

/** Lecturas de las sesiones del Consejo, siempre acotadas al conjunto de la sesión. */
@Injectable()
export class CouncilSessionsQueryService {
  constructor(
    @InjectRepository(CouncilSession)
    private readonly sessions: Repository<CouncilSession>,
    @InjectRepository(CouncilSessionInvitee)
    private readonly invitees: Repository<CouncilSessionInvitee>,
    private readonly dataSource: DataSource,
    private readonly memberships: MembershipsService,
    private readonly council: CouncilQueryService,
    private readonly storage: StorageService,
  ) {}

  /** Miembros activos del consejo: a quienes se enviaría la convocatoria. */
  async convocationRecipients(
    tenantId: string,
  ): Promise<ConvocationRecipientView[]> {
    const members = await this.council.activeMembers(tenantId);
    return members.map(({ id, memberName, role }) => ({
      councilMemberId: id,
      memberName,
      role,
    }));
  }

  async list(
    tenantId: string,
    query: ListCouncilSessionsQueryDto,
  ): Promise<PaginatedView<CouncilSessionSummaryView>> {
    const builder = this.sessions
      .createQueryBuilder('session')
      .where('session.tenantId = :tenantId', { tenantId });
    if (query.search) {
      builder.andWhere('session.minutesCode ILIKE :search', {
        search: containsPattern(query.search),
      });
    }
    if (query.year) {
      builder.andWhere(
        `EXTRACT(YEAR FROM session.heldAt AT TIME ZONE 'America/Bogota') = :year`,
        { year: query.year },
      );
    }
    if (query.status) {
      builder.andWhere('session.status = :status', { status: query.status });
    }

    const [items, total] = await builder
      .orderBy('session.heldAt', 'DESC')
      .addOrderBy('session.createdAt', 'DESC')
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();
    const invitees = await this.inviteesOf(items.map(({ id }) => id));

    return {
      items: items.map((session) =>
        toSessionSummaryView(session, invitees.get(session.id) ?? []),
      ),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async detail(
    tenantId: string,
    id: string,
    viewerMembershipId: string,
  ): Promise<CouncilSessionDetailView> {
    const manager = this.dataSource.manager;
    const session = await findCouncilSession(manager, tenantId, id);
    const [convocation, invitees, logs] = await Promise.all([
      manager
        .getRepository(CouncilSessionConvocation)
        .findOneBy({ sessionId: id }),
      this.invitees.find({
        where: { tenantId, sessionId: id },
        order: { memberName: 'ASC' },
      }),
      manager.getRepository(AuditLog).find({
        where: {
          tenantId,
          entityType: AuditEntityType.CouncilSession,
          entityId: id,
        },
        order: { createdAt: 'ASC' },
      }),
    ]);
    const names = await this.memberships.displayNamesOf(tenantId, [
      ...(session.createdById ? [session.createdById] : []),
      ...(session.minutesUploadedById ? [session.minutesUploadedById] : []),
      ...logs.flatMap(({ actorUserId }) => (actorUserId ? [actorUserId] : [])),
    ]);
    const mine = invitees.find(
      ({ membershipId }) => membershipId === viewerMembershipId,
    );

    return {
      ...toSessionSummaryView(session, invitees),
      convocation: convocation ? toConvocationView(convocation) : null,
      invitees: invitees.map(toInviteeView),
      myInvitee: mine ? toInviteeView(mine) : null,
      attendanceOpen: attendanceOpen(session),
      cancellationReason: session.cancellationReason,
      cancelledAt: session.cancelledAt,
      createdByName: session.createdById
        ? (names.get(session.createdById) ?? null)
        : null,
      minutes: await this.minutesOf(session, names),
      canUploadMinutes: minutesUploadError(session) === null,
      history: logs.map((log) => ({
        id: log.id,
        action: log.action,
        actorName: log.actorUserId
          ? (names.get(log.actorUserId) ?? null)
          : null,
        newValues: log.newValues,
        createdAt: log.createdAt,
      })),
    };
  }

  private async minutesOf(
    session: CouncilSession,
    names: Map<string, string>,
  ): Promise<MinutesView | null> {
    const { minutesCode, minutesKey, minutesFileName, minutesSha256 } = session;
    if (!minutesCode || !minutesKey || !minutesFileName || !minutesSha256) {
      return null;
    }
    return {
      code: minutesCode,
      fileName: minutesFileName,
      sizeBytes: session.minutesSizeBytes ?? 0,
      sha256: minutesSha256,
      uploadedAt: session.minutesUploadedAt,
      uploadedByName: session.minutesUploadedById
        ? (names.get(session.minutesUploadedById) ?? null)
        : null,
      url: await this.storage.getAccessUrl(
        session.tenantId,
        minutesKey,
        'private',
      ),
    };
  }

  private async inviteesOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, CouncilSessionInvitee[]>> {
    const grouped = new Map<string, CouncilSessionInvitee[]>();
    if (!sessionIds.length) return grouped;
    const invitees = await this.invitees.find({
      where: { sessionId: In([...sessionIds]) },
    });
    for (const invitee of invitees) {
      grouped.set(invitee.sessionId, [
        ...(grouped.get(invitee.sessionId) ?? []),
        invitee,
      ]);
    }
    return grouped;
  }
}
