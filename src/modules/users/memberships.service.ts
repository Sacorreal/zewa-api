import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { TenantStatus } from '../tenants/entities/tenant.entity';
import {
  MembershipRole,
  MembershipRoleName,
} from './entities/membership-role.entity';
import { Membership, MembershipStatus } from './entities/membership.entity';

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
}
