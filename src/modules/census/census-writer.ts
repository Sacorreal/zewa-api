import { Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { chunked } from '../../utils/chunked';
import {
  type HouseholdKinship,
  OccupantStatus,
  PropertyOccupant,
  PROPERTY_OCCUPANT_UNIQUE_COLUMNS,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import {
  type AssignmentActor,
  RoleAssignments,
} from '../role-assignments/role-assignments';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import type { MemberProfile } from '../users/entities/membership.entity';
import { MemberEnrollment } from '../users/member-enrollment';
import { MembershipsService } from '../users/memberships.service';
import type { MemberProfileDto, OccupantDetailsDto } from './dto/occupant.dto';

/** Rol del conjunto que otorga cada relación con un inmueble. */
export const ROLE_BY_RELATION: Record<PropertyRelation, MembershipRoleName> = {
  [PropertyRelation.Owner]: MembershipRoleName.Propietario,
  [PropertyRelation.Lessee]: MembershipRoleName.Residente,
  [PropertyRelation.Resident]: MembershipRoleName.Residente,
};

/** Relaciones que otorgan el mismo rol (arrendatarios y residentes comparten RESIDENTE). */
const relationsGranting = (role: MembershipRoleName): PropertyRelation[] =>
  Object.values(PropertyRelation).filter(
    (relation) => ROLE_BY_RELATION[relation] === role,
  );

const LEFT_CENSUS_REASON =
  'Sin relaciones de ese tipo en el censo del conjunto.';

/** Datos de la relación con el inmueble (ver `RELATION_DETAIL_FIELDS`). */
export interface OccupantDetails {
  arrivalOn: string | null;
  kinship: HouseholdKinship | null;
}

export interface OccupantEntry {
  propertyId: string;
  relation: PropertyRelation;
  email: string;
  profile: MemberProfile;
  details: OccupantDetails;
}

/** El censo registra todos los datos personales: lo omitido queda en `null`. */
export function toMemberProfile(dto: MemberProfileDto): MemberProfile {
  return {
    firstName: dto.firstName,
    lastName: dto.lastName,
    documentType: dto.documentType ?? null,
    documentNumber: dto.documentNumber ?? null,
    phone: dto.phone ?? null,
    landlinePhone: dto.landlinePhone ?? null,
    alternatePhone: dto.alternatePhone ?? null,
    birthDate: dto.birthDate ?? null,
  };
}

export function toOccupantDetails(dto: OccupantDetailsDto): OccupantDetails {
  return { arrivalOn: dto.arrivalOn ?? null, kinship: dto.kinship ?? null };
}

/**
 * Única ruta de escritura del censo (alta manual y carga masiva). Por cada
 * persona: vinculación al conjunto (`MemberEnrollment`), relación con el
 * inmueble en PENDING (o la existente, con sus datos actualizados) y el rol
 * que le corresponde. Es idempotente: repetir una entrada no duplica nada.
 */
@Injectable()
export class CensusWriter {
  constructor(
    private readonly enrollment: MemberEnrollment,
    private readonly memberships: MembershipsService,
    private readonly roles: RoleAssignments,
  ) {}

  async register(
    tenantId: string,
    entries: readonly OccupantEntry[],
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<PropertyOccupant[]> {
    if (entries.length === 0) return [];

    const membershipOf = await this.enrollment.enroll(
      tenantId,
      entries,
      manager,
    );
    const relations = entries.map((entry) => ({
      tenantId,
      propertyId: entry.propertyId,
      membershipId: membershipOf(entry.email).id,
      relation: entry.relation,
      status: OccupantStatus.Pending,
      ...entry.details,
    }));
    const repository = manager.getRepository(PropertyOccupant);
    for (const chunk of chunked(relations)) {
      await repository
        .createQueryBuilder()
        .insert()
        .values(chunk)
        .orUpdate(['arrival_on', 'kinship'], PROPERTY_OCCUPANT_UNIQUE_COLUMNS)
        .execute();
    }

    await this.roles.grantMany(
      tenantId,
      relations.map(({ membershipId, relation }) => ({
        membershipId,
        role: ROLE_BY_RELATION[relation],
      })),
      actor,
      manager,
    );

    return repository.findBy({
      tenantId,
      membershipId: In(relations.map(({ membershipId }) => membershipId)),
      propertyId: In(relations.map(({ propertyId }) => propertyId)),
    });
  }

  /**
   * Los datos personales son de la membresía (aplican a todas sus
   * relaciones); los de la relación, solo a esta.
   */
  async update(
    occupant: PropertyOccupant,
    profile: MemberProfile,
    details: OccupantDetails,
    manager: EntityManager,
  ): Promise<void> {
    await this.memberships.updateProfile(
      occupant.membershipId,
      profile,
      manager,
    );
    await manager.getRepository(PropertyOccupant).update(occupant.id, details);
  }

  /**
   * Retira la relación. Si la persona ya no tiene relaciones que otorguen ese
   * rol se le revoca (queda en el historial), y si su membresía seguía
   * pendiente y sin roles activos, se borra (el usuario se conserva).
   */
  async unregister(
    occupant: PropertyOccupant,
    actor: AssignmentActor,
    manager: EntityManager,
  ): Promise<void> {
    const repository = manager.getRepository(PropertyOccupant);
    await repository.delete(occupant.id);

    const role = ROLE_BY_RELATION[occupant.relation];
    const stillRelated = await repository.existsBy({
      membershipId: occupant.membershipId,
      relation: In(relationsGranting(role)),
    });
    if (!stillRelated) {
      await this.roles.revokeRole(
        occupant.tenantId,
        occupant.membershipId,
        role,
        LEFT_CENSUS_REASON,
        actor,
        manager,
      );
      await this.memberships.removePendingWithoutRoles(
        [occupant.membershipId],
        manager,
      );
    }
  }
}
