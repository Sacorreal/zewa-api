import { MembershipStatus } from '../users/entities/membership.entity';

/**
 * Transiciones de la vinculación con el conjunto (RF-04). Finalizar
 * (`REVOKED`) es definitivo y conserva el historial; la cuenta global no se
 * toca.
 */
const TRANSITIONS: Readonly<
  Record<MembershipStatus, readonly MembershipStatus[]>
> = {
  [MembershipStatus.Pending]: [MembershipStatus.Revoked],
  [MembershipStatus.Active]: [
    MembershipStatus.Suspended,
    MembershipStatus.Revoked,
  ],
  [MembershipStatus.Suspended]: [
    MembershipStatus.Active,
    MembershipStatus.Revoked,
  ],
  [MembershipStatus.Revoked]: [],
};

export const canChangeMembershipStatus = (
  from: MembershipStatus,
  to: MembershipStatus,
): boolean => TRANSITIONS[from].includes(to);

/** Una vinculación finalizada ya no admite roles nuevos. */
export const acceptsRoles = (status: MembershipStatus): boolean =>
  status !== MembershipStatus.Revoked;
