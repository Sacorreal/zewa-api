import { Injectable } from '@nestjs/common';
import { EventBusService } from '../../shared/events';
import {
  generateSecureToken,
  hashToken,
} from '../../utils/crypto/secure-token';
import type { ClosedSession } from './council-session-closing';
import type { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import type { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
import {
  type CouncilSessionSigner,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import type { CouncilSession } from './entities/council-session.entity';

/** Enlace de respuesta a la convocatoria: vence a la hora de la sesión. */
export interface InvitationLink {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

export const newInvitationLink = (session: CouncilSession): InvitationLink => {
  const token = generateSecureToken();
  return { token, tokenHash: hashToken(token), expiresAt: session.heldAt };
};

const HOUR_MS = 60 * 60 * 1000;

/** Enlace de firma del acta: vence a las `ttlHours` (se renueva con el reenvío). */
export const newSignatureLink = (
  ttlHours: number,
  now: Date = new Date(),
): InvitationLink => {
  const token = generateSecureToken();
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + ttlHours * HOUR_MS),
  };
};

/** Firmante con el token en claro de su enlace y si tiene firma registrada. */
export interface SignerWithLink {
  signer: CouncilSessionSigner;
  token: string;
  hasSignature: boolean;
}

/** Quien creó la sesión, para avisarle cuando alguien no firma. */
export interface SessionCreatorContact {
  name: string;
  email: string;
}

/** Convocado con el token en claro de su enlace, listo para avisar tras el commit. */
export interface InviteeWithLink {
  invitee: CouncilSessionInvitee;
  token: string;
}

/**
 * Correos de las sesiones del Consejo, que salen por el bus después del
 * commit: uno por convocado, a nombre del conjunto.
 */
@Injectable()
export class CouncilSessionNotices {
  constructor(private readonly eventBus: EventBusService) {}

  convened(
    session: CouncilSession,
    convocation: CouncilSessionConvocation,
    invitees: readonly InviteeWithLink[],
  ): void {
    for (const { invitee, token } of invitees) {
      this.eventBus.emit('council-session.convened', {
        inviteeId: invitee.id,
        tenantId: session.tenantId,
        email: invitee.memberEmail,
        memberName: invitee.memberName,
        kind: session.kind,
        heldAt: session.heldAt,
        modality: convocation.modality,
        location: convocation.location,
        meetingUrl: convocation.meetingUrl,
        purpose: convocation.purpose,
        calendarUid: convocation.calendarUid,
        responseToken: token,
      });
    }
  }

  cancelled(
    session: CouncilSession,
    convocation: CouncilSessionConvocation,
    invitees: readonly CouncilSessionInvitee[],
  ): void {
    for (const invitee of invitees) {
      this.eventBus.emit('council-session.cancelled', {
        inviteeId: invitee.id,
        tenantId: session.tenantId,
        email: invitee.memberEmail,
        memberName: invitee.memberName,
        kind: session.kind,
        heldAt: session.heldAt,
        reason: session.cancellationReason ?? '',
        calendarUid: convocation.calendarUid,
      });
    }
  }

  /** Solicitud de firma: un correo por firmante con el acta adjunta. */
  signatureRequested(
    session: CouncilSession,
    signers: readonly SignerWithLink[],
  ): void {
    for (const { signer, token, hasSignature } of signers) {
      this.eventBus.emit('council-session.signature-requested', {
        signerId: signer.id,
        tenantId: session.tenantId,
        email: signer.memberEmail,
        memberName: signer.memberName,
        sessionRole: signer.sessionRole,
        kind: session.kind,
        heldAt: session.heldAt,
        minutesCode: session.minutesCode ?? '',
        minutesKey: session.minutesKey ?? '',
        minutesFileName: session.minutesFileName ?? 'acta.pdf',
        hasSignature,
        expiresAt: signer.tokenExpiresAt ?? new Date(),
        signatureToken: token,
      });
    }
  }

  /** Constancia al firmante y, si no firmó, aviso a quien creó la sesión. */
  signatureAnswered(
    session: CouncilSession,
    signer: CouncilSessionSigner,
    creator: SessionCreatorContact | null,
  ): void {
    const answeredAt = signer.answeredAt ?? new Date();
    const answer =
      signer.answer === SignerAnswer.NotSigned ? 'NOT_SIGNED' : 'SIGNED';
    const common = {
      signerId: signer.id,
      tenantId: session.tenantId,
      sessionRole: signer.sessionRole,
      kind: session.kind,
      heldAt: session.heldAt,
      minutesCode: session.minutesCode ?? '',
      answeredAt,
    };
    this.eventBus.emit('council-session.signature-answered', {
      ...common,
      email: signer.memberEmail,
      memberName: signer.memberName,
      answer,
      comment: signer.comment,
      minutesSha256: signer.minutesSha256 ?? '',
    });
    if (answer === 'NOT_SIGNED' && creator) {
      this.eventBus.emit('council-session.signature-declined', {
        ...common,
        email: creator.email,
        recipientName: creator.name,
        signerName: signer.memberName,
        comment: signer.comment ?? '',
      });
    }
  }

  /** Sesión cerrada: el acta firmada a cada firmante y al buzón del consejo. */
  closed({ session, recipients, tally }: ClosedSession): void {
    for (const { email, name } of recipients) {
      this.eventBus.emit('council-session.closed', {
        sessionId: session.id,
        tenantId: session.tenantId,
        email,
        recipientName: name,
        kind: session.kind,
        heldAt: session.heldAt,
        minutesCode: session.minutesCode ?? '',
        signedMinutesKey: session.signedMinutesKey ?? '',
        signedMinutesFileName: session.signedMinutesFileName ?? 'acta.pdf',
        signed: tally.signed,
        notSigned: tally.notSigned,
      });
    }
  }
}
