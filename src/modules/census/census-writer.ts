import { ConflictException, Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { chunked } from '../../utils/chunked';
import { normalizeEmail } from '../../utils/email';
import {
  OccupantStatus,
  PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import type { MemberProfile } from '../users/entities/membership.entity';
import { MembershipsService } from '../users/memberships.service';
import { UsersService } from '../users/users.service';
import type { MemberProfileDto } from './dto/occupant.dto';

/** Rol del conjunto que otorga cada relación con un inmueble. */
export const ROLE_BY_RELATION: Record<PropertyRelation, MembershipRoleName> = {
  [PropertyRelation.Owner]: MembershipRoleName.Propietario,
  [PropertyRelation.Lessee]: MembershipRoleName.Residente,
};

export const PLATFORM_USER_IN_CENSUS =
  'El correo pertenece a un usuario de la plataforma; usa otro correo.';

export interface OccupantEntry {
  propertyId: string;
  relation: PropertyRelation;
  email: string;
  profile: MemberProfile;
}

export function toMemberProfile(dto: MemberProfileDto): MemberProfile {
  return {
    firstName: dto.firstName,
    lastName: dto.lastName,
    documentType: dto.documentType ?? null,
    documentNumber: dto.documentNumber ?? null,
    phone: dto.phone ?? null,
  };
}

/**
 * Única ruta de escritura del censo (alta manual y carga masiva). Por cada
 * persona: usuario pendiente si no existe, membresía del conjunto con sus
 * datos, relación con el inmueble en PENDING y el rol que le corresponde.
 * Es idempotente: repetir una entrada no duplica nada.
 */
@Injectable()
export class CensusWriter {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
  ) {}

  async register(
    tenantId: string,
    entries: readonly OccupantEntry[],
    manager: EntityManager,
  ): Promise<PropertyOccupant[]> {
    if (entries.length === 0) return [];

    const users = await this.users.findOrCreatePendingMany(
      entries.map(({ email }) => email),
      manager,
    );
    const userOf = (email: string) => {
      const user = users.get(normalizeEmail(email));
      if (!user) throw new Error(`Usuario no resuelto para ${email}.`);
      if (user.platformRole)
        throw new ConflictException(PLATFORM_USER_IN_CENSUS);
      return user;
    };

    const memberships = await this.memberships.upsertMemberProfiles(
      tenantId,
      mergeProfilesByUser(entries, (email) => userOf(email).id),
      manager,
    );
    const membershipIdOf = (email: string) => {
      const membership = memberships.get(userOf(email).id);
      if (!membership) throw new Error(`Membresía no resuelta para ${email}.`);
      return membership.id;
    };

    const relations = entries.map((entry) => ({
      tenantId,
      propertyId: entry.propertyId,
      membershipId: membershipIdOf(entry.email),
      relation: entry.relation,
      status: OccupantStatus.Pending,
    }));
    const repository = manager.getRepository(PropertyOccupant);
    for (const chunk of chunked(relations)) {
      await repository
        .createQueryBuilder()
        .insert()
        .values(chunk)
        .orIgnore()
        .execute();
    }

    await this.memberships.grantRoles(
      relations.map(({ membershipId, relation }) => ({
        membershipId,
        role: ROLE_BY_RELATION[relation],
      })),
      manager,
    );

    return repository.findBy({
      tenantId,
      membershipId: In(relations.map(({ membershipId }) => membershipId)),
      propertyId: In(relations.map(({ propertyId }) => propertyId)),
    });
  }

  /** Los datos personales son de la membresía: aplican a todas sus relaciones. */
  updateProfile(
    occupant: PropertyOccupant,
    profile: MemberProfile,
    manager: EntityManager,
  ): Promise<void> {
    return this.memberships.updateProfile(
      occupant.membershipId,
      profile,
      manager,
    );
  }

  /**
   * Retira la relación. Si la persona ya no tiene relaciones de ese tipo
   * pierde el rol, y si su membresía seguía pendiente y sin roles, se borra
   * (el usuario se conserva).
   */
  async unregister(
    occupant: PropertyOccupant,
    manager: EntityManager,
  ): Promise<void> {
    const repository = manager.getRepository(PropertyOccupant);
    await repository.delete(occupant.id);

    const stillRelated = await repository.existsBy({
      membershipId: occupant.membershipId,
      relation: occupant.relation,
    });
    if (!stillRelated) {
      await this.memberships.revokeRole(
        occupant.membershipId,
        ROLE_BY_RELATION[occupant.relation],
        manager,
      );
      await this.memberships.removePendingWithoutRoles(
        [occupant.membershipId],
        manager,
      );
    }
  }
}

/**
 * Una persona puede aparecer en varias filas (p. ej. dueña de dos
 * apartamentos): sus datos se toman de la primera fila y las siguientes solo
 * completan los campos vacíos.
 */
function mergeProfilesByUser(
  entries: readonly OccupantEntry[],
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
  };
}
