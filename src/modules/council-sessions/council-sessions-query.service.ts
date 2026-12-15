import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type FindOptionsWhere, In, Repository } from 'typeorm';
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
import { signatureRequestError } from './signers-rules';
import {
  type ConvocationRecipientView,
  type CouncilSessionDetailView,
  type CouncilSessionSummaryView,
  type MinutesView,
  type SignedMinutesView,
  toConvocationView,
  toInviteeView,
  toSessionSummaryView,
  toSignerView,
} from './council-sessions.views';
import type { ListCouncilSessionsQueryDto } from './dto/council-session.dto';
import { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
import { CouncilSessionSigner } from './entities/council-session-signer.entity';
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
    @InjectRepository(CouncilSessionSigner)
    private readonly signers: Repository<CouncilSessionSigner>,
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
    const ids = items.map(({ id }) => id);
    const [invitees, signers] = await Promise.all([
      groupBySession(this.invitees, ids),
      groupBySession(this.signers, ids),
    ]);

    return {
      items: items.map((session) =>
        toSessionSummaryView(
          session,
          invitees.get(session.id) ?? [],
          signers.get(session.id) ?? [],
        ),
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
    const [convocation, invitees, signers, logs] = await Promise.all([
      manager
        .getRepository(CouncilSessionConvocation)
        .findOneBy({ sessionId: id }),
      this.invitees.find({
        where: { tenantId, sessionId: id },
        order: { memberName: 'ASC' },
      }),
      this.signers.find({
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
    const mySigner = signers.find(
      ({ membershipId }) => membershipId === viewerMembershipId,
    );

    return {
      ...toSessionSummaryView(session, invitees, signers),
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
      signers: signers.map(toSignerView),
      mySigner: mySigner ? toSignerView(mySigner) : null,
      canRequestSignatures: signatureRequestError(session) === null,
      closedAt: session.closedAt,
      signedMinutes: await this.signedMinutesOf(session),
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

  private async signedMinutesOf(
    session: CouncilSession,
  ): Promise<SignedMinutesView | null> {
    const { signedMinutesKey, signedMinutesFileName, signedMinutesSha256 } =
      session;
    if (!signedMinutesKey || !signedMinutesFileName || !signedMinutesSha256) {
      return null;
    }
    return {
      fileName: signedMinutesFileName,
      sizeBytes: session.signedMinutesSizeBytes ?? 0,
      sha256: signedMinutesSha256,
      url: await this.storage.getAccessUrl(
        session.tenantId,
        signedMinutesKey,
        'private',
      ),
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
}

/** Filas de las sesiones indicadas, agrupadas por sesión (convocados o firmantes). */
async function groupBySession<T extends { sessionId: string }>(
  repository: Repository<T>,
  sessionIds: readonly string[],
): Promise<Map<string, T[]>> {
  const grouped = new Map<string, T[]>();
  if (!sessionIds.length) return grouped;
  const rows = await repository.find({
    where: { sessionId: In([...sessionIds]) } as FindOptionsWhere<T>,
  });
  for (const row of rows) {
    grouped.set(row.sessionId, [...(grouped.get(row.sessionId) ?? []), row]);
  }
  return grouped;
}
