import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { chunked } from '../../utils/chunked';
import { TenantStatus } from '../tenants/entities/tenant.entity';
import {
  MembershipRole,
  MembershipRoleName,
} from './entities/membership-role.entity';
import {
  type MemberProfile,
  Membership,
  MembershipStatus,
} from './entities/membership.entity';

const PROFILE_COLUMNS = [
  'first_name',
  'last_name',
  'document_type',
  'document_number',
  'phone',
];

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

  /** Membresías del usuario con su tenant y roles (para elegir dónde operar). */
  findForUser(userId: string): Promise<Membership[]> {
    return this.memberships.find({
      where: { userId },
      relations: { tenant: true, roles: true },
      order: { createdAt: 'ASC' },
    });
  }

  /** Única fuente de autorización operativa: membresía y tenant activos. */
  findOperable(userId: string, tenantId: string): Promise<Membership | null> {
    return this.memberships.findOne({
      where: { userId, tenantId, ...OPERABLE },
      relations: { tenant: true, roles: true },
    });
  }

  /** Membresías operables con el rol dado en el tenant de ese NIT normalizado. */
  findOperableByTenantTaxId(
    taxId: string,
    role: MembershipRoleName,
  ): Promise<Membership[]> {
    return this.memberships.find({
      where: {
        ...OPERABLE,
        tenant: { ...OPERABLE.tenant, taxId },
        roles: { role },
      },
      relations: { user: true, tenant: true, roles: true },
      order: { createdAt: 'ASC' },
    });
  }

  /** Membresías operables del usuario con alguno de los roles dados. */
  findOperableForUserWithRoles(
    userId: string,
    roles: readonly MembershipRoleName[],
  ): Promise<Membership[]> {
    return this.memberships.find({
      where: { userId, ...OPERABLE, roles: { role: In([...roles]) } },
      relations: { tenant: true, roles: true },
      order: { createdAt: 'ASC' },
    });
  }

  findByTenantAndRole(
    tenantId: string,
    role: MembershipRoleName,
  ): Promise<Membership[]> {
    return this.memberships.find({
      where: { tenantId, roles: { role } },
      relations: { user: true, roles: true },
      order: { createdAt: 'ASC' },
    });
  }

  findByTenant(tenantId: string): Promise<Membership[]> {
    return this.memberships.find({
      where: { tenantId },
      relations: { user: true, roles: true },
      order: { createdAt: 'ASC' },
    });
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
        .orUpdate(PROFILE_COLUMNS, ['user_id', 'tenant_id'])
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

  /** Agrega los roles que falten (idempotente). */
  async grantRoles(
    grants: readonly { membershipId: string; role: MembershipRoleName }[],
    manager: EntityManager,
  ): Promise<void> {
    for (const chunk of chunked(grants)) {
      await manager
        .getRepository(MembershipRole)
        .createQueryBuilder()
        .insert()
        .values(chunk.map(({ membershipId, role }) => ({ membershipId, role })))
        .orIgnore()
        .execute();
    }
  }

  async revokeRole(
    membershipId: string,
    role: MembershipRoleName,
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(MembershipRole).delete({ membershipId, role });
  }

  /** Borra las membresías pendientes que se quedaron sin ningún rol. */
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
        'NOT EXISTS (SELECT 1 FROM membership_roles r WHERE r.membership_id = memberships.id)',
      )
      .execute();
  }
}
