import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { normalizeEmail } from '../../utils/email';
import type { MemberProfile, Membership } from './entities/membership.entity';
import { MembershipsService } from './memberships.service';
import { UsersService } from './users.service';

export const PLATFORM_USER_AS_MEMBER =
  'El correo pertenece a un usuario de la plataforma; usa otro correo.';

export interface EnrollmentEntry {
  email: string;
  profile: MemberProfile;
}

/** Membresía de cada correo vinculado, para seguir trabajando con ella. */
export type MembershipByEmail = (email: string) => Membership;

/**
 * Vincula personas a un conjunto sin duplicar identidades (identidad única):
 * usuario pendiente si el correo no existe, membresía del conjunto con sus
 * datos personales. No cambia el estado ni los roles de una membresía
 * existente. La comparten el censo y «Roles y responsabilidades».
 */
@Injectable()
export class MemberEnrollment {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
  ) {}

  async enroll(
    tenantId: string,
    entries: readonly EnrollmentEntry[],
    manager: EntityManager,
  ): Promise<MembershipByEmail> {
    const users = await this.users.findOrCreatePendingMany(
      entries.map(({ email }) => email),
      manager,
    );
    const userOf = (email: string) => {
      const user = users.get(normalizeEmail(email));
      if (!user) throw new Error(`Usuario no resuelto para ${email}.`);
      if (user.platformRole) {
        throw new ConflictException(PLATFORM_USER_AS_MEMBER);
      }
      return user;
    };

    const memberships = await this.memberships.upsertMemberProfiles(
      tenantId,
      mergeProfilesByUser(entries, (email) => userOf(email).id),
      manager,
    );
    return (email: string) => {
      const membership = memberships.get(userOf(email).id);
      if (!membership) throw new Error(`Membresía no resuelta para ${email}.`);
      return membership;
    };
  }
}

/**
 * Una persona puede aparecer en varias filas (p. ej. dueña de dos
 * apartamentos): sus datos se toman de la primera fila y las siguientes solo
 * completan los campos vacíos.
 */
function mergeProfilesByUser(
  entries: readonly EnrollmentEntry[],
  userIdOf: (email: string) => string,
): { userId: string; profile: MemberProfile }[] {
  const byUser = new Map<string, MemberProfile>();
  for (const { email, profile } of entries) {
    const userId = userIdOf(email);
    const current = byUser.get(userId);
    byUser.set(userId, current ? fillBlanks(current, profile) : { ...profile });
  }
  return [...byUser].map(([userId, profile]) => ({ userId, profile }));
}

function fillBlanks(base: MemberProfile, extra: MemberProfile): MemberProfile {
  return {
    firstName: base.firstName ?? extra.firstName,
    lastName: base.lastName ?? extra.lastName,
    documentType: base.documentType ?? extra.documentType,
    documentNumber: base.documentNumber ?? extra.documentNumber,
    phone: base.phone ?? extra.phone,
    landlinePhone: base.landlinePhone ?? extra.landlinePhone,
    alternatePhone: base.alternatePhone ?? extra.alternatePhone,
    birthDate: base.birthDate ?? extra.birthDate,
  };
}
