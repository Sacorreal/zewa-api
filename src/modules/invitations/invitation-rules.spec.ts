import { InvitationAudience } from './entities/invitation.entity';
import {
  INVITATION_UNUSABLE_MESSAGES,
  unusableMessage,
  unusableReason,
} from './invitation-rules';

const NOW = new Date('2026-11-25T12:00:00Z');
const future = new Date('2026-11-26T12:00:00Z');
const past = new Date('2026-11-24T12:00:00Z');

describe('unusableReason', () => {
  it('una invitación vigente puede usarse', () => {
    expect(
      unusableReason(
        { acceptedAt: null, revokedAt: null, expiresAt: future },
        NOW,
      ),
    ).toBeNull();
  });

  it('no puede usarse dos veces', () => {
    expect(
      unusableReason(
        { acceptedAt: past, revokedAt: null, expiresAt: future },
        NOW,
      ),
    ).toBe('ACCEPTED');
  });

  it('no puede usarse si fue reemplazada por un reenvío', () => {
    expect(
      unusableReason(
        { acceptedAt: null, revokedAt: past, expiresAt: future },
        NOW,
      ),
    ).toBe('REVOKED');
  });

  it('no puede usarse después de expirar (incluido el instante exacto)', () => {
    expect(
      unusableReason(
        { acceptedAt: null, revokedAt: null, expiresAt: past },
        NOW,
      ),
    ).toBe('EXPIRED');
    expect(
      unusableReason(
        { acceptedAt: null, revokedAt: null, expiresAt: NOW },
        NOW,
      ),
    ).toBe('EXPIRED');
  });
});

describe('unusableMessage', () => {
  it('al administrador le pide el enlace a ZEWA', () => {
    expect(unusableMessage('EXPIRED', InvitationAudience.Administrator)).toBe(
      INVITATION_UNUSABLE_MESSAGES.EXPIRED,
    );
  });

  it('a una persona del conjunto le pide el enlace a la administración', () => {
    const message = unusableMessage('EXPIRED', InvitationAudience.Member);
    expect(message).toContain('administración del conjunto');
    expect(message).not.toContain('ZEWA');
  });

  it('los demás motivos no dependen de la audiencia', () => {
    expect(unusableMessage('ACCEPTED', InvitationAudience.Member)).toBe(
      INVITATION_UNUSABLE_MESSAGES.ACCEPTED,
    );
  });
});
