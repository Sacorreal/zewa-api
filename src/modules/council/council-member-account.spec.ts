import { InvitationDeliveryStatus } from '../invitations/entities/invitation.entity';
import { MembershipStatus } from '../users/entities/membership.entity';
import { UserStatus } from '../users/entities/user.entity';
import {
  accountStatusOf,
  activationBlocker,
  CouncilAccountStatus,
  hasActiveAccount,
} from './council-member-account';

const NOW = new Date('2026-12-14T12:00:00Z');
const future = new Date('2026-12-15T12:00:00Z');
const past = new Date('2026-12-13T12:00:00Z');

const pendingUser = {
  status: UserStatus.PendingActivation,
  passwordHash: null,
};
const activeUser = { status: UserStatus.Active, passwordHash: '$argon2id$x' };
const pendingMembership = { status: MembershipStatus.Pending };
const activeMembership = { status: MembershipStatus.Active };

const invitation = (
  changes: Partial<{
    acceptedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
    deliveryStatus: InvitationDeliveryStatus;
  }> = {},
) => ({
  acceptedAt: null,
  revokedAt: null,
  expiresAt: future,
  deliveryStatus: InvitationDeliveryStatus.Sent,
  ...changes,
});

describe('hasActiveAccount', () => {
  it('exige usuario activo con contraseña y vinculación activa', () => {
    expect(hasActiveAccount(activeUser, activeMembership)).toBe(true);
    expect(hasActiveAccount(activeUser, pendingMembership)).toBe(false);
    expect(hasActiveAccount(pendingUser, activeMembership)).toBe(false);
    expect(
      hasActiveAccount(
        { status: UserStatus.Active, passwordHash: null },
        activeMembership,
      ),
    ).toBe(false);
  });
});

describe('accountStatusOf', () => {
  it('con cuenta activa no importa la invitación', () => {
    expect(
      accountStatusOf(activeUser, activeMembership, invitation(), NOW),
    ).toBe(CouncilAccountStatus.Active);
  });

  it('sin invitación, o con una vencida, usada o reemplazada, está pendiente', () => {
    for (const latest of [
      null,
      invitation({ expiresAt: past }),
      invitation({ revokedAt: past }),
      invitation({ acceptedAt: past }),
    ]) {
      expect(accountStatusOf(pendingUser, pendingMembership, latest, NOW)).toBe(
        CouncilAccountStatus.PendingActivation,
      );
    }
  });

  it('con un enlace vigente se ve enviada o fallida según la entrega', () => {
    expect(
      accountStatusOf(pendingUser, pendingMembership, invitation(), NOW),
    ).toBe(CouncilAccountStatus.ActivationSent);
    expect(
      accountStatusOf(
        pendingUser,
        pendingMembership,
        invitation({ deliveryStatus: InvitationDeliveryStatus.Pending }),
        NOW,
      ),
    ).toBe(CouncilAccountStatus.ActivationSent);
    expect(
      accountStatusOf(
        pendingUser,
        pendingMembership,
        invitation({ deliveryStatus: InvitationDeliveryStatus.Failed }),
        NOW,
      ),
    ).toBe(CouncilAccountStatus.ActivationFailed);
  });
});

describe('activationBlocker', () => {
  it('permite activar a quien está pendiente', () => {
    expect(activationBlocker(pendingUser, pendingMembership)).toBeNull();
  });

  it('no reactiva por correo una vinculación suspendida ni un usuario deshabilitado', () => {
    expect(
      activationBlocker(pendingUser, { status: MembershipStatus.Suspended }),
    ).not.toBeNull();
    expect(
      activationBlocker({ status: UserStatus.Disabled }, pendingMembership),
    ).not.toBeNull();
  });
});
