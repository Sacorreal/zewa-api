import {
  type CouncilMember,
  CouncilMemberStatus,
  SEATED_STATUSES,
} from './entities/council-member.entity';

/** Estado que ve el usuario: un pendiente con el enlace vencido se muestra como `EXPIRED`. */
export type CouncilMemberDisplayStatus = CouncilMemberStatus | 'EXPIRED';

type StatusFacts = Pick<CouncilMember, 'status' | 'tokenExpiresAt'>;

export function isAcceptanceExpired(
  { status, tokenExpiresAt }: StatusFacts,
  now: Date = new Date(),
): boolean {
  return (
    status === CouncilMemberStatus.Pending &&
    tokenExpiresAt !== null &&
    tokenExpiresAt <= now
  );
}

export function displayStatus(
  member: StatusFacts,
  now: Date = new Date(),
): CouncilMemberDisplayStatus {
  return isAcceptanceExpired(member, now) ? 'EXPIRED' : member.status;
}

/** Pendientes (aun vencidos) y vigentes ocupan cupo y admiten cambios del administrador. */
export const isSeated = ({ status }: Pick<CouncilMember, 'status'>): boolean =>
  SEATED_STATUSES.includes(status);

export type AcceptanceUnusableReason = 'NOT_FOUND' | 'ANSWERED' | 'EXPIRED';

export const ACCEPTANCE_UNUSABLE_MESSAGES: Record<
  AcceptanceUnusableReason,
  string
> = {
  NOT_FOUND:
    'El enlace no es válido o fue reemplazado por uno más reciente. Revisa tu correo.',
  ANSWERED: 'Este nombramiento ya fue respondido.',
  EXPIRED:
    'El enlace venció. Pide al administrador del conjunto que te lo envíe de nuevo.',
};

/** Lo que la auditoría guarda de un nombramiento: rol y estado, nunca el token. */
export const memberValues = ({
  role,
  status,
}: Pick<CouncilMember, 'role' | 'status'>): Record<string, unknown> => ({
  role,
  status,
});

/** Un enlace sirve mientras el nombramiento siga pendiente y antes de vencer. */
export function acceptanceUnusableReason(
  member: StatusFacts | null,
  now: Date = new Date(),
): AcceptanceUnusableReason | null {
  if (!member) return 'NOT_FOUND';
  if (member.status !== CouncilMemberStatus.Pending) return 'ANSWERED';
  if (isAcceptanceExpired(member, now)) return 'EXPIRED';
  return null;
}
