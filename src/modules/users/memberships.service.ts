import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { chunked } from '../../utils/chunked';
import { TenantStatus } from '../tenants/entities/tenant.entity';
import {
  MembershipRole,
  MembershipRoleName,
  RoleAssignmentStatus,
} from './entities/membership-role.entity';
import {
  type MemberProfile,
  Membership,
  MembershipStatus,
} from './entities/membership.entity';
import { memberDisplayName } from './member-display-name';
import {
  effectiveOnParams,
  effectiveRoleExistsSql,
  isEffective,
} from './role-assignment-rules';

const PROFILE_COLUMNS = [
  'first_name',
  'last_name',
  'document_type',
  'document_number',
  'phone',
];

/** Solo se actualizan si la entrada los trae (ver `MemberCensusDetails`). */
const CENSUS_DETAIL_COLUMNS = [
  'landline_phone',
  'alternate_phone',
  'birth_date',
];

const carriesCensusDetails = ({ profile }: MemberProfileEntry) =>
  profile.birthDate !== undefined;

export interface MemberProfileEntry {
  userId: string;
  profile: MemberProfile;
}

/** Criterio de operabilidad: membresía y tenant activos. */
const OPERABLE = {
  status: MembershipStatus.Active,
  tenant: { status: TenantStatus.Active },
} as const;

@Injectable()
export class MembershipsService {
  constructor(
    @InjectRepository(Membership)
    private readonly memberships: Repository<Membership>,
  ) {}

  /** Crea la membresía pendiente con su rol, dentro de la transacción indicada. */
  create(
    params: { userId: string; tenantId: string; role: MembershipRoleName },
    manager: EntityManager,
  ): Promise<Membership> {
    const repository = manager.getRepository(Membership);
    return repository.save(
      repository.create({
        userId: params.userId,
        tenantId: params.tenantId,
        status: MembershipStatus.Pending,
        roles: [
          manager.getRepository(MembershipRole).create({ role: params.role }),
        ],
      }),
    );
  }

  /**
   * Membresías del usuario con su tenant y sus roles vigentes (para elegir
   * dónde operar).
   */
  async findForUser(userId: string): Promise<Membership[]> {
    const memberships = await this.memberships.find({
      where: { userId },
      relations: { tenant: true, roles: true },
      order: { createdAt: 'ASC' },
    });
    return memberships.map(withEffectiveRoles);
  }

  /** Única fuente de autorización operativa: membresía y tenant activos. */
  findOperable(userId: string, tenantId: string): Promise<Membership | null> {
    return this.memberships.findOne({
      where: { userId, tenantId, ...OPERABLE },
      relations: { tenant: true },
    });
  }

  /** Membresías operables con el rol vigente dado en el tenant de ese NIT normalizado. */
  findOperableByTenantTaxId(
    taxId: string,
    role: MembershipRoleName,
  ): Promise<Membership[]> {
    return this.operableWithRoles([role])
      .innerJoinAndSelect('membership.user', 'user')
      .andWhere('tenant.taxId = :taxId', { taxId })
      .getMany();
  }

  /** Membresías operables del usuario con alguno de los roles dados vigente. */
  findOperableForUserWithRoles(
    userId: string,
    roles: readonly MembershipRoleName[],
  ): Promise<Membership[]> {
    return this.operableWithRoles(roles)
      .andWhere('membership.userId = :userId', { userId })
      .getMany();
  }

  /** Membresías del conjunto con el rol vigente dado. */
  async findByTenantAndRole(
    tenantId: string,
    role: MembershipRoleName,
  ): Promise<Membership[]> {
    const memberships = await this.memberships
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.user', 'user')
      .leftJoinAndSelect('membership.roles', 'roles')
      .where('membership.tenantId = :tenantId', { tenantId })
      .andWhere(effectiveRoleExistsSql('membership', 'roleFilter'), {
        roleFilter: [role],
        ...effectiveOnParams(),
      })
      .orderBy('membership.createdAt', 'ASC')
      .getMany();
    return memberships.map(withEffectiveRoles);
  }

  async findByTenant(tenantId: string): Promise<Membership[]> {
    const memberships = await this.memberships.find({
      where: { tenantId },
      relations: { user: true, roles: true },
      order: { createdAt: 'ASC' },
    });
    return memberships.map(withEffectiveRoles);
  }

  /** Nombre para mostrar de cada usuario en el conjunto (los que no son miembros no aparecen). */
  async displayNamesOf(
    tenantId: string,
    userIds: readonly string[],
  ): Promise<Map<string, string>> {
    const ids = [...new Set(userIds)];
    if (!ids.length) return new Map();
    const memberships = await this.memberships.find({
      where: { tenantId, userId: In(ids) },
      relations: { user: true },
    });
    return new Map(
      memberships.map((membership) => [
        membership.userId,
        memberDisplayName(membership, membership.user?.email ?? ''),
      ]),
    );
  }

  private operableWithRoles(roles: readonly MembershipRoleName[]) {
    return this.memberships
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.tenant', 'tenant')
      .where('membership.status = :membershipStatus', {
        membershipStatus: MembershipStatus.Active,
      })
      .andWhere('tenant.status = :tenantStatus', {
        tenantStatus: TenantStatus.Active,
      })
      .andWhere(effectiveRoleExistsSql('membership', 'roleFilter'), {
        roleFilter: [...roles],
        ...effectiveOnParams(),
      })
      .orderBy('membership.createdAt', 'ASC');
  }

  /**
   * Asegura la membresía de cada usuario en el conjunto (si falta, la crea
   * pendiente y sin roles) y guarda sus datos personales. No cambia el estado
   * ni los roles de una membresía existente. Devuelve las membresías por usuario.
   */
  async upsertMemberProfiles(
    tenantId: string,
    entries: readonly MemberProfileEntry[],
    manager: EntityManager,
  ): Promise<Map<string, Membership>> {
    const repository = manager.getRepository(Membership);
    for (const chunk of chunked(entries)) {
      await repository
        .createQueryBuilder()
        .insert()
        .values(
          chunk.map(({ userId, profile }) => ({
            userId,
            tenantId,
            status: MembershipStatus.Pending,
            ...profile,
          })),
        )
        .orUpdate(
          chunk.every(carriesCensusDetails)
            ? [...PROFILE_COLUMNS, ...CENSUS_DETAIL_COLUMNS]
            : PROFILE_COLUMNS,
          ['user_id', 'tenant_id'],
        )
        .execute();
    }
    const memberships = await repository.findBy({
      tenantId,
      userId: In(entries.map(({ userId }) => userId)),
    });
    return new Map(memberships.map((m) => [m.userId, m]));
  }

  /** Reemplaza los datos personales de la membresía. */
  async updateProfile(
    membershipId: string,
    profile: MemberProfile,
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(Membership).update(membershipId, profile);
  }

  /**
   * Borra las membresías pendientes (nunca usadas) que se quedaron sin roles
   * activos; con ellas se van las asignaciones revocadas que no llegaron a
   * otorgar acceso.
   */
  async removePendingWithoutRoles(
    membershipIds: readonly string[],
    manager: EntityManager,
  ): Promise<void> {
    if (membershipIds.length === 0) return;
    await manager
      .getRepository(Membership)
      .createQueryBuilder()
      .delete()
      .where('id IN (:...membershipIds)', { membershipIds })
      .andWhere('status = :status', { status: MembershipStatus.Pending })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM membership_roles r WHERE r.membership_id = memberships.id AND r.status = :activeRole)`,
        { activeRole: RoleAssignmentStatus.Active },
      )
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM proxy_authorizations p WHERE p.attorney_membership_id = memberships.id)',
      )
      .execute();
  }
}

/** Deja en `roles` solo las asignaciones que otorgan permisos hoy. */
function withEffectiveRoles(membership: Membership): Membership {
  membership.roles = (membership.roles ?? []).filter((role) =>
    isEffective(role),
  );
  return membership;
}
