import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { canEmbedPng, generatePdf, mergePdfs } from '../../utils/pdf';
import { AuditAction } from '../audit/audit-action';
import { CouncilNotificationRecipient } from '../council/council-notification-recipient';
import { Tenant } from '../tenants/entities/tenant.entity';
import {
  councilMinutesSignatureSheet,
  type SheetSigner,
} from './council-minutes-signature-sheet';
import {
  CouncilSessionAudit,
  type SessionActor,
} from './council-session-audit';
import {
  CouncilSessionSigner,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import {
  type CouncilSession,
  CouncilSessionStatus,
} from './entities/council-session.entity';
import { type SignatureTally, tallySignatures } from './signers-rules';

/** A quién se envía el acta firmada: cada firmante y el buzón colectivo del consejo. */
export interface ClosingRecipient {
  email: string;
  name: string | null;
}

export interface ClosedSession {
  session: CouncilSession;
  recipients: ClosingRecipient[];
  tally: SignatureTally;
}

/**
 * Cierre de una sesión cuyos firmantes ya respondieron: genera la hoja de
 * firmas, la une al acta en un solo PDF, lo guarda y deja la sesión cerrada.
 * Corre dentro de la transacción de la última respuesta (con la sesión
 * bloqueada): si algo falla, la respuesta se revierte y el PDF subido se
 * borra, porque su key queda en `uploads`.
 */
@Injectable()
export class CouncilSessionClosing {
  private readonly logger = new Logger(CouncilSessionClosing.name);

  constructor(
    private readonly storage: StorageService,
    private readonly audit: CouncilSessionAudit,
    private readonly councilRecipient: CouncilNotificationRecipient,
  ) {}

  async close(
    manager: EntityManager,
    session: CouncilSession,
    minutes: Buffer,
    uploads: string[],
    actor: SessionActor,
  ): Promise<ClosedSession> {
    const signers = await manager
      .getRepository(CouncilSessionSigner)
      .findBy({ tenantId: session.tenantId, sessionId: session.id });
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: session.tenantId });

    const signedMinutes = await mergePdfs([
      { fileName: session.minutesFileName ?? 'acta.pdf', content: minutes },
      {
        fileName: 'hoja-de-firmas.pdf',
        content: await this.signatureSheet(session, tenant, signers),
      },
    ]);
    const fileName = `${session.minutesCode}-firmada.pdf`;
    const { key } = await this.storage.upload({
      tenantId: session.tenantId,
      category: 'council-sessions',
      visibility: 'private',
      fileName,
      contentType: 'application/pdf',
      body: signedMinutes,
    });
    uploads.push(key);

    Object.assign(session, {
      status: CouncilSessionStatus.Closed,
      signedMinutesKey: key,
      signedMinutesFileName: fileName,
      signedMinutesSizeBytes: signedMinutes.length,
      signedMinutesSha256: createHash('sha256')
        .update(signedMinutes)
        .digest('hex'),
      closedAt: new Date(),
    });
    await manager.save(session);
    const tally = tallySignatures(signers);
    const { signed, notSigned } = tally;
    await this.audit.record(manager, actor, session, {
      action: AuditAction.CouncilSessionClosed,
      previousValues: { status: CouncilSessionStatus.CollectingSignatures },
      newValues: {
        status: session.status,
        minutesCode: session.minutesCode,
        signedMinutesFileName: fileName,
        signedMinutesSizeBytes: signedMinutes.length,
        signedMinutesSha256: session.signedMinutesSha256,
        signed,
        notSigned,
      },
    });

    return {
      session,
      recipients: await this.recipientsOf(manager, session, signers),
      tally,
    };
  }

  private async signatureSheet(
    session: CouncilSession,
    tenant: Tenant,
    signers: readonly CouncilSessionSigner[],
  ): Promise<Buffer> {
    const [logo, sheetSigners] = await Promise.all([
      tenant.logoKey ? this.storage.read(tenant.id, tenant.logoKey) : null,
      Promise.all(signers.map((signer) => this.sheetSignerOf(signer))),
    ]);
    return generatePdf(
      councilMinutesSignatureSheet({
        tenantName: tenant.name,
        logo,
        minutesCode: session.minutesCode ?? '',
        kind: session.kind,
        heldAt: session.heldAt,
        minutesSha256: session.minutesSha256 ?? '',
        signers: sheetSigners,
      }),
    );
  }

  /**
   * La imagen es la copia guardada al firmar, no la del perfil (que puede
   * cambiar). Una imagen dañada no debe impedir el cierre: esa firma queda
   * solo con el texto, como la de quien no registró imagen.
   */
  private async sheetSignerOf(
    signer: CouncilSessionSigner,
  ): Promise<SheetSigner> {
    return {
      ...this.sheetFieldsOf(signer),
      image: await this.signatureImageOf(signer),
    };
  }

  private sheetFieldsOf(
    signer: CouncilSessionSigner,
  ): Omit<SheetSigner, 'image'> {
    return {
      name: signer.memberName,
      sessionRole: signer.sessionRole,
      signed: signer.answer === SignerAnswer.Signed,
      answeredAt: signer.answeredAt ?? new Date(),
      ipAddress: signer.ipAddress,
      comment: signer.comment,
    };
  }

  private async signatureImageOf(
    signer: CouncilSessionSigner,
  ): Promise<Buffer | null> {
    if (!signer.signatureImageKey) return null;
    const image = await this.storage.read(
      signer.tenantId,
      signer.signatureImageKey,
    );
    if (await canEmbedPng(image)) return image;
    this.logger.warn(
      `La imagen de la firma ${signer.id} no se puede incrustar; la hoja muestra solo el texto.`,
    );
    return null;
  }

  private async recipientsOf(
    manager: EntityManager,
    session: CouncilSession,
    signers: readonly CouncilSessionSigner[],
  ): Promise<ClosingRecipient[]> {
    const mailbox = await this.councilRecipient.emailOf(
      session.tenantId,
      manager,
    );
    const recipients = new Map<string, ClosingRecipient>();
    for (const { memberEmail, memberName } of signers) {
      recipients.set(memberEmail.toLowerCase(), {
        email: memberEmail,
        name: memberName,
      });
    }
    if (mailbox && !recipients.has(mailbox.toLowerCase())) {
      recipients.set(mailbox.toLowerCase(), { email: mailbox, name: null });
    }
    return [...recipients.values()];
  }
}
