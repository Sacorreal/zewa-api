import { MembershipStatus } from '../users/entities/membership.entity';
import {
  acceptsRoles,
  canChangeMembershipStatus,
} from './membership-status-rules';

describe('membership-status-rules', () => {
  it('suspende y reactiva una membresía activa', () => {
    expect(
      canChangeMembershipStatus(
        MembershipStatus.Active,
        MembershipStatus.Suspended,
      ),
    ).toBe(true);
    expect(
      canChangeMembershipStatus(
        MembershipStatus.Suspended,
        MembershipStatus.Active,
      ),
    ).toBe(true);
  });

  it('finalizar es definitivo', () => {
    for (const to of Object.values(MembershipStatus)) {
      expect(canChangeMembershipStatus(MembershipStatus.Revoked, to)).toBe(
        false,
      );
    }
    expect(acceptsRoles(MembershipStatus.Revoked)).toBe(false);
  });

  it('una pendiente solo se puede finalizar (se activa con su cuenta)', () => {
    expect(
      canChangeMembershipStatus(
        MembershipStatus.Pending,
        MembershipStatus.Active,
      ),
    ).toBe(false);
    expect(
      canChangeMembershipStatus(
        MembershipStatus.Pending,
        MembershipStatus.Revoked,
      ),
    ).toBe(true);
  });
});
