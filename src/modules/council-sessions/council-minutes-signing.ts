import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { StorageService } from '../../shared/storage';
import { hashToken } from '../../utils/crypto/secure-token';
import { PNG_CONTENT_TYPE } from '../../utils/image/png-upload';
import { AuditAction } from '../audit/audit-action';
import { MemberSignatures } from '../member-signatures/member-signatures.service';
import { Tenant } from '../tenants/entities/tenant.entity';
import { MembershipsService } from '../users/memberships.service';
import { Membership } from '../users/entities/membership.entity';
import { User } from '../users/entities/user.entity';
import { CouncilSessionAudit } from './council-session-audit';
import {
  CouncilSessionNotices,
  type SessionCreatorContact,
} from './council-session-notices';
import type {
  MinutesSignaturePreview,
  SignatureAnswerResult,
} from './council-sessions.views';
import type { SignatureAnswerDto } from './dto/council-session.dto';
import {
  CouncilSessionSigner,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import type { CouncilSession } from './entities/council-session.entity';
import { findCouncilSession } from './find-council-session';
import {
  collectingSignatures,
  SIGNER_RULE_MESSAGES,
  signatureAnswerError,
} from './signers-rules';

export const SIGNING_MESSAGES = {
  invalidLink: 'El enlace para firmar el acta no es válido.',
  expiredLink:
    'El enlace para firmar el acta venció. Pide a la secretaría del consejo que te lo reenvíe.',
  notSigner: 'No eres firmante del acta de esta sesión.',
  alreadyAnswered: 'Ya respondiste la solicitud de firma de esta acta.',
  tampered:
    'El acta guardada no coincide con la que se envió a firma. Avisa a la administración.',
} as const;

/** Quién responde: el dueño del enlace o el consejero con su sesión iniciada. */
interface SigningActor {
  actorUserId: string | null;
  meta: RequestMeta;
}

/** Lo que se prepara fuera de la transacción: la huella del acta y la copia de la firma. */
interface PreparedAnswer {
  minutesSha256: string;
  signatureImageKey: string | null;
}

/**
 * Respuesta de un firmante al acta («Firmo» o «No firmo»), desde el enlace
 * del correo o desde la sesión iniciada. Guarda la evidencia de la firma
 * electrónica: fecha y hora, IP, navegador y la huella del acta mostrada; si
 * firma con una imagen registrada, la copia para que cambiarla después no
 * altere el acta. Una respuesta es definitiva.
 */
@Injectable()
export class CouncilMinutesSigning {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly signatures: MemberSignatures,
    private readonly memberships: MembershipsService,
    private readonly audit: CouncilSessionAudit,
    private readonly notices: CouncilSessionNotices,
  ) {}

  async preview(token: string): Promise<MinutesSignaturePreview> {
    const manager = this.dataSource.manager;
    const signer = await this.signerByToken(manager, token);
    const session = await findCouncilSession(
      manager,
      signer.tenantId,
      signer.sessionId,
    );
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: signer.tenantId });
    const signaturePreviewUrl = signer.membershipId
      ? await this.signatures.previewUrlOf(signer.membershipId)
      : null;
    return {
      tenantName: tenant.name,
      memberName: signer.memberName,
      sessionRole: signer.sessionRole,
      kind: session.kind,
      heldAt: session.heldAt,
      minutesCode: session.minutesCode ?? '',
      minutesFileName: session.minutesFileName ?? 'acta.pdf',
      minutesUrl: await this.storage.getAccessUrl(
        session.tenantId,
        session.minutesKey ?? '',
        'private',
      ),
      minutesSha256: session.minutesSha256 ?? '',
      hasSignature: signaturePreviewUrl !== null,
      signaturePreviewUrl,
      answer: signer.answer,
      comment: signer.comment,
      answeredAt: signer.answeredAt,
      expiresAt: signer.tokenExpiresAt,
    };
  }

  async answerByToken(
    token: string,
    dto: SignatureAnswerDto,
    meta: RequestMeta,
  ): Promise<SignatureAnswerResult> {
    const found = await this.signerByToken(this.dataSource.manager, token);
    const actorUserId = await this.userIdOf(found.membershipId);
    return this.answer(found, dto, { actorUserId, meta });
  }

  /** El consejero responde su propia solicitud (la membresía sale de la sesión). */
  async answerAsMember(
    tenantId: string,
    sessionId: string,
    membershipId: string,
    dto: SignatureAnswerDto,
    actor: SigningActor,
  ): Promise<SignatureAnswerResult> {
    await findCouncilSession(this.dataSource.manager, tenantId, sessionId);
    const signer = await this.dataSource
      .getRepository(CouncilSessionSigner)
      .findOneBy({ tenantId, sessionId, membershipId });
    if (!signer) throw new NotFoundException(SIGNING_MESSAGES.notSigner);
    return this.answer(signer, dto, actor);
  }

  private async answer(
    found: CouncilSessionSigner,
    dto: SignatureAnswerDto,
    actor: SigningActor,
  ): Promise<SignatureAnswerResult> {
    const answer = dto.answer as SignerAnswer;
    const invalid = signatureAnswerError({ answer, comment: dto.comment });
    if (invalid) throw new BadRequestException(invalid);
    if (found.answer !== SignerAnswer.Pending) {
      throw new ConflictException(SIGNING_MESSAGES.alreadyAnswered);
    }

    const session = await findCouncilSession(
      this.dataSource.manager,
      found.tenantId,
      found.sessionId,
    );
    if (!collectingSignatures(session)) {
      throw new ConflictException(SIGNER_RULE_MESSAGES.notCollecting);
    }
    const prepared = await this.prepare(session, found, answer);
    const copies = prepared.signatureImageKey
      ? [prepared.signatureImageKey]
      : [];

    const result = await this.storage.withUploadRollback(
      session.tenantId,
      copies,
      () =>
        this.dataSource.transaction((manager) =>
          this.record(manager, found, { ...dto, answer }, prepared, actor),
        ),
    );
    this.notices.signatureAnswered(
      result.session,
      result.signer,
      result.creator,
    );
    return {
      answer: result.signer.answer,
      answeredAt: result.signer.answeredAt!,
    };
  }

  /**
   * Con la sesión bloqueada (dos respuestas simultáneas se atienden en orden)
   * verifica que el acta siga siendo la enviada y guarda la respuesta.
   */
  private async record(
    manager: EntityManager,
    found: CouncilSessionSigner,
    { answer, comment }: { answer: SignerAnswer; comment?: string | null },
    prepared: PreparedAnswer,
    { actorUserId, meta }: SigningActor,
  ): Promise<{
    session: CouncilSession;
    signer: CouncilSessionSigner;
    creator: SessionCreatorContact | null;
  }> {
    const session = await findCouncilSession(
      manager,
      found.tenantId,
      found.sessionId,
      true,
    );
    if (!collectingSignatures(session)) {
      throw new ConflictException(SIGNER_RULE_MESSAGES.notCollecting);
    }
    if (session.minutesSha256 !== prepared.minutesSha256) {
      throw new ConflictException(SIGNING_MESSAGES.tampered);
    }
    const repository = manager.getRepository(CouncilSessionSigner);
    const signer = await repository.findOneOrFail({
      where: { id: found.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (signer.answer !== SignerAnswer.Pending) {
      throw new ConflictException(SIGNING_MESSAGES.alreadyAnswered);
    }

    Object.assign(signer, {
      answer,
      comment: comment ?? null,
      answeredAt: new Date(),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      minutesSha256: prepared.minutesSha256,
      signatureImageKey: prepared.signatureImageKey,
      answeredByUserId: actorUserId,
    });
    await repository.save(signer);
    await this.audit.record(manager, { actorUserId, meta }, session, {
      action:
        answer === SignerAnswer.Signed
          ? AuditAction.CouncilMinutesSigned
          : AuditAction.CouncilMinutesNotSigned,
      newValues: {
        signerId: signer.id,
        memberName: signer.memberName,
        sessionRole: signer.sessionRole,
        comment: signer.comment,
        answeredAt: signer.answeredAt!.toISOString(),
        ipAddress: signer.ipAddress,
        userAgent: signer.userAgent,
        minutesSha256: signer.minutesSha256,
        withSignatureImage: signer.signatureImageKey !== null,
      },
    });

    const creator =
      answer === SignerAnswer.NotSigned
        ? await this.creatorOf(manager, session)
        : null;
    return { session, signer, creator };
  }

  /**
   * Fuera de la transacción: la huella del acta guardada (que debe coincidir
   * con la de la carga) y, si firma con imagen registrada, su copia.
   */
  private async prepare(
    session: CouncilSession,
    signer: CouncilSessionSigner,
    answer: SignerAnswer,
  ): Promise<PreparedAnswer> {
    const minutes = await this.storage.read(
      session.tenantId,
      session.minutesKey ?? '',
    );
    const minutesSha256 = createHash('sha256').update(minutes).digest('hex');
    if (answer !== SignerAnswer.Signed || !signer.membershipId) {
      return { minutesSha256, signatureImageKey: null };
    }
    const image = await this.signatures.imageOf(signer.membershipId);
    if (!image) return { minutesSha256, signatureImageKey: null };
    const { key } = await this.storage.upload({
      tenantId: session.tenantId,
      category: 'council-sessions',
      visibility: 'private',
      fileName: `firma-${signer.id}.png`,
      contentType: PNG_CONTENT_TYPE,
      body: await this.storage.read(image.tenantId, image.key),
    });
    return { minutesSha256, signatureImageKey: key };
  }

  private async signerByToken(
    manager: EntityManager,
    token: string,
  ): Promise<CouncilSessionSigner> {
    const signer = await manager
      .getRepository(CouncilSessionSigner)
      .findOneBy({ tokenHash: hashToken(token) });
    if (!signer) throw new BadRequestException(SIGNING_MESSAGES.invalidLink);
    if (
      signer.answer === SignerAnswer.Pending &&
      (!signer.tokenExpiresAt || signer.tokenExpiresAt.getTime() <= Date.now())
    ) {
      throw new BadRequestException(SIGNING_MESSAGES.expiredLink);
    }
    return signer;
  }

  private async userIdOf(membershipId: string | null): Promise<string | null> {
    if (!membershipId) return null;
    const membership = await this.dataSource
      .getRepository(Membership)
      .findOneBy({ id: membershipId });
    return membership?.userId ?? null;
  }

  /** Quien creó la sesión, para avisarle cuando alguien no firma. */
  private async creatorOf(
    manager: EntityManager,
    session: CouncilSession,
  ): Promise<SessionCreatorContact | null> {
    if (!session.createdById) return null;
    const user = await manager
      .getRepository(User)
      .findOneBy({ id: session.createdById });
    if (!user) return null;
    const names = await this.memberships.displayNamesOf(session.tenantId, [
      user.id,
    ]);
    return { email: user.email, name: names.get(user.id) ?? user.email };
  }
}
