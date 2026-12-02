import type { Membership } from './entities/membership.entity';

/** Nombre para mostrar de una persona del conjunto; el correo si no tiene nombre. */
export function memberDisplayName(
  membership: Pick<Membership, 'firstName' | 'lastName'>,
  email: string,
): string {
  const name = [membership.firstName, membership.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || email;
}
