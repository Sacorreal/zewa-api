import { Injectable } from '@nestjs/common';
import { EventBusService } from '../../shared/events';
import {
  generateSecureToken,
  hashToken,
} from '../../utils/crypto/secure-token';
import type { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import type { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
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
}
