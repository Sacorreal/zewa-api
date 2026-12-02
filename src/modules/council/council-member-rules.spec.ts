import {
  acceptanceUnusableReason,
  displayStatus,
  isSeated,
} from './council-member-rules';
import { CouncilMemberStatus } from './entities/council-member.entity';

const NOW = new Date('2026-12-01T12:00:00Z');
const FUTURE = new Date('2026-12-08T12:00:00Z');
const PAST = new Date('2026-11-30T12:00:00Z');

describe('council-member-rules', () => {
  it('muestra como vencido un pendiente con el enlace expirado', () => {
    expect(
      displayStatus(
        { status: CouncilMemberStatus.Pending, tokenExpiresAt: PAST },
        NOW,
      ),
    ).toBe('EXPIRED');
    expect(
      displayStatus(
        { status: CouncilMemberStatus.Pending, tokenExpiresAt: FUTURE },
        NOW,
      ),
    ).toBe(CouncilMemberStatus.Pending);
    expect(
      displayStatus(
        { status: CouncilMemberStatus.Active, tokenExpiresAt: null },
        NOW,
      ),
    ).toBe(CouncilMemberStatus.Active);
  });

  it('solo pendientes y vigentes ocupan cupo', () => {
    expect(isSeated({ status: CouncilMemberStatus.Pending })).toBe(true);
    expect(isSeated({ status: CouncilMemberStatus.Active })).toBe(true);
    expect(isSeated({ status: CouncilMemberStatus.Declined })).toBe(false);
    expect(isSeated({ status: CouncilMemberStatus.Removed })).toBe(false);
  });

  it('explica por qué un enlace de aceptación no sirve', () => {
    expect(acceptanceUnusableReason(null, NOW)).toBe('NOT_FOUND');
    expect(
      acceptanceUnusableReason(
        { status: CouncilMemberStatus.Active, tokenExpiresAt: null },
        NOW,
      ),
    ).toBe('ANSWERED');
    expect(
      acceptanceUnusableReason(
        { status: CouncilMemberStatus.Pending, tokenExpiresAt: PAST },
        NOW,
      ),
    ).toBe('EXPIRED');
    expect(
      acceptanceUnusableReason(
        { status: CouncilMemberStatus.Pending, tokenExpiresAt: FUTURE },
        NOW,
      ),
    ).toBeNull();
  });
});
