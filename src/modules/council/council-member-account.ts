import {
  type Invitation,
  InvitationDeliveryStatus,
} from '../invitations/entities/invitation.entity';
import { unusableReason } from '../invitations/invitation-rules';
import {
  type Membership,
  MembershipStatus,
} from '../users/entities/membership.entity';
import { type User, UserStatus } from '../users/entities/user.entity';

/** Estado de la cuenta de un consejero, tal como lo ve el administrador. */
export enum CouncilAccountStatus {
  /** Puede iniciar sesión por el acceso de residentes. */
  Active = 'ACTIVE',
  /** Sin cuenta y sin un enlace de activación vigente. */
  PendingActivation = 'PENDING_ACTIVATION',
  /** Tiene un enlace de activación vigente (enviado o en envío). */
  ActivationSent = 'ACTIVATION_SENT',
  /** El último enlace vigente no se pudo entregar. */
  ActivationFailed = 'ACTIVATION_FAILED',
}

/** Lo que exige el login: usuario activo con contraseña y vinculación activa con el conjunto. */
export const hasActiveAccount = (
  user: Pick<User, 'status' | 'passwordHash'>,
  membership: Pick<Membership, 'status'>,
): boolean =>
  user.status === UserStatus.Active &&
  Boolean(user.passwordHash) &&
  membership.status === MembershipStatus.Active;

export function accountStatusOf(
  user: Pick<User, 'status' | 'passwordHash'>,
  membership: Pick<Membership, 'status'>,
  latestInvitation: Pick<
    Invitation,
    'acceptedAt' | 'revokedAt' | 'expiresAt' | 'deliveryStatus'
  > | null,
  now: Date = new Date(),
): CouncilAccountStatus {
  if (hasActiveAccount(user, membership)) return CouncilAccountStatus.Active;
  if (!latestInvitation || unusableReason(latestInvitation, now)) {
    return CouncilAccountStatus.PendingActivation;
  }
  return latestInvitation.deliveryStatus === InvitationDeliveryStatus.Failed
    ? CouncilAccountStatus.ActivationFailed
    : CouncilAccountStatus.ActivationSent;
}

/**
 * Por qué no se puede activar la cuenta, o `null` si se puede. Una vinculación
 * suspendida o finalizada, o un usuario deshabilitado, no se reactivan por correo.
 */
export function activationBlocker(
  user: Pick<User, 'status'>,
  membership: Pick<Membership, 'status'>,
): string | null {
  if (user.status === UserStatus.Disabled) {
    return 'La cuenta de la persona está deshabilitada.';
  }
  if (
    membership.status === MembershipStatus.Suspended ||
    membership.status === MembershipStatus.Revoked
  ) {
    return 'La vinculación de la persona con el conjunto está suspendida o finalizada.';
  }
  return null;
}
