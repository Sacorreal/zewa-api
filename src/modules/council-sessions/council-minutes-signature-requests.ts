import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { CouncilQueryService } from '../council/council-query.service';
import { MemberSignatures } from '../member-signatures/member-signatures.service';
import { CouncilSessionAudit } from './council-session-audit';
import {
  CouncilSessionNotices,
  newSignatureLink,
  type SignerWithLink,
} from './council-session-notices';
import {
  COUNCIL_SESSIONS_OPTIONS,
  type CouncilSessionsOptions,
} from './council-sessions.config';
import type { SignatureCandidateView } from './council-sessions.views';
import type { SignatureRequestDto } from './dto/council-session.dto';
import {
  CouncilSessionInvitee,
  InvitationResponse,
} from './entities/council-session-invitee.entity';
import {
  CouncilSessionSigner,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import { CouncilSessionStatus } from './entities/council-session.entity';
import { findCouncilSession } from './find-council-session';
import {
  collectingSignatures,
  SIGNER_RULE_MESSAGES,
  signatureRequestError,
  signersError,
  suggestedSessionRole,
} from './signers-rules';

const REQUEST_MESSAGES = {
  signerNotFound: 'La persona no es firmante del acta de esta sesión.',
  alreadyAnswered: 'La persona ya respondió; no hay enlace que reenviar.',
  noMembership:
    'Un firmante ya no está vinculado al conjunto: no puede firmar el acta.',
} as const;

/**
 * Envío del acta a firma: a quién (una parte del consejo, si hubo ausencias)
 * y con qué rol en la sesión. Desde aquí el acta y los firmantes son
 * inmutables (servicio y trigger). Los correos salen después del commit.
 */
@Injectable()
export class CouncilMinutesSignatureRequests {
  constructor(
    private readonly dataSource: DataSource,
    private readonly council: CouncilQueryService,
    private readonly signatures: MemberSignatures,
    private readonly audit: CouncilSessionAudit,
    private readonly notices: CouncilSessionNotices,
    @Inject(COUNCIL_SESSIONS_OPTIONS)
    private readonly options: CouncilSessionsOptions,
  ) {}

  /** Miembros activos, con el rol sugerido y la preselección por asistencia. */
  async candidates(
    tenantId: string,
    sessionId: string,
  ): Promise<SignatureCandidateView[]> {
    const manager = this.dataSource.manager;
    const session = await findCouncilSession(manager, tenantId, sessionId);
    const [accounts, invitees] = await Promise.all([
      this.council.activeMemberAccounts(tenantId),
      manager
        .getRepository(CouncilSessionInvitee)
        .findBy({ tenantId, sessionId }),
    ]);
    const withSignature = await this.signatures.registeredAmong(
      accounts.flatMap(({ member }) =>
        member.membershipId ? [member.membershipId] : [],
      ),
    );
    const responses = new Map(
      invitees.map(({ councilMemberId, response }) => [
        councilMemberId,
        response,
      ]),
    );

    return accounts.map(({ member, hasActiveAccount }) => {
      const attendance = responses.get(member.id) ?? null;
      return {
        councilMemberId: member.id,
        memberName: member.memberName,
        memberEmail: member.memberEmail,
        permanentRole: member.role,
        suggestedSessionRole: suggestedSessionRole(member.role),
        attendance,
        preselected: session.convened
          ? attendance === InvitationResponse.Accepted
          : true,
        hasActiveAccount,
        hasSignature: member.membershipId
          ? withSignature.has(member.membershipId)
          : false,
      };
    });
  }

  async request(
    tenantId: string,
    sessionId: string,
    { signers: choices }: SignatureRequestDto,
    actor: AuditActor,
  ): Promise<void> {
    const sent = await this.dataSource.transaction(async (manager) => {
      const session = await findCouncilSession(
        manager,
        tenantId,
        sessionId,
        true,
      );
      const notReady = signatureRequestError(session);
      if (notReady) throw new ConflictException(notReady);

      const members = await this.council.activeMembers(tenantId, manager);
      const error = signersError(choices, new Set(members.map(({ id }) => id)));
      if (error) throw new BadRequestException(error);
      const byId = new Map(members.map((member) => [member.id, member]));
      if (
        choices.some(
          ({ councilMemberId }) => !byId.get(councilMemberId)?.membershipId,
        )
      ) {
        throw new BadRequestException(REQUEST_MESSAGES.noMembership);
      }

      const repository = manager.getRepository(CouncilSessionSigner);
      const created = await Promise.all(
        choices.map(async ({ councilMemberId, sessionRole }) => {
          const member = byId.get(councilMemberId)!;
          const link = newSignatureLink(this.options.signatureTtlHours);
          const signer = await repository.save(
            repository.create({
              tenantId,
              sessionId,
              councilMemberId,
              membershipId: member.membershipId,
              memberName: member.memberName,
              memberEmail: member.memberEmail,
              sessionRole,
              answer: SignerAnswer.Pending,
              tokenHash: link.tokenHash,
              tokenExpiresAt: link.expiresAt,
            }),
          );
          return { signer, token: link.token };
        }),
      );

      session.status = CouncilSessionStatus.CollectingSignatures;
      await manager.save(session);
      await this.audit.record(manager, actor, session, {
        action: AuditAction.CouncilSignaturesRequested,
        previousValues: { status: CouncilSessionStatus.MinutesLoaded },
        newValues: {
          status: session.status,
          minutesCode: session.minutesCode,
          signers: created.map(({ signer }) => ({
            memberName: signer.memberName,
            sessionRole: signer.sessionRole,
          })),
        },
      });
      return { session, created };
    });

    this.notices.signatureRequested(
      sent.session,
      await this.withSignatureFlags(sent.created),
    );
  }

  /** Nuevo enlace (el anterior deja de servir) para quien aún no responde. */
  async resend(
    tenantId: string,
    sessionId: string,
    signerId: string,
    actor: AuditActor,
  ): Promise<void> {
    const sent = await this.dataSource.transaction(async (manager) => {
      const session = await findCouncilSession(
        manager,
        tenantId,
        sessionId,
        true,
      );
      if (!collectingSignatures(session)) {
        throw new ConflictException(SIGNER_RULE_MESSAGES.notCollecting);
      }
      const signer = await manager.getRepository(CouncilSessionSigner).findOne({
        where: { tenantId, sessionId, id: signerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!signer) throw new NotFoundException(REQUEST_MESSAGES.signerNotFound);
      if (signer.answer !== SignerAnswer.Pending) {
        throw new ConflictException(REQUEST_MESSAGES.alreadyAnswered);
      }
      const link = newSignatureLink(this.options.signatureTtlHours);
      Object.assign(signer, {
        tokenHash: link.tokenHash,
        tokenExpiresAt: link.expiresAt,
      });
      await manager.getRepository(CouncilSessionSigner).save(signer);
      await this.audit.record(manager, actor, session, {
        action: AuditAction.CouncilSignatureRequestResent,
        newValues: { signerId: signer.id, memberName: signer.memberName },
      });
      return { session, signer, token: link.token };
    });
    this.notices.signatureRequested(
      sent.session,
      await this.withSignatureFlags([sent]),
    );
  }

  /** El correo sugiere cargar la firma a quien no la tiene registrada. */
  private async withSignatureFlags(
    created: readonly Omit<SignerWithLink, 'hasSignature'>[],
  ): Promise<SignerWithLink[]> {
    const registered = await this.signatures.registeredAmong(
      created.flatMap(({ signer }) =>
        signer.membershipId ? [signer.membershipId] : [],
      ),
    );
    return created.map((item) => ({
      ...item,
      hasSignature: item.signer.membershipId
        ? registered.has(item.signer.membershipId)
        : false,
    }));
  }
}
