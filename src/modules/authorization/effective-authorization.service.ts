import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { todayInColombia } from '../../utils/colombia-date';
import type { MembershipRoleName } from '../users/entities/membership-role.entity';
import { effectiveAssignmentSql } from '../users/role-assignment-rules';

/** Roles vigentes de una membresía y la unión de las capacidades que otorgan. */
export interface EffectiveAuthorization {
  roles: MembershipRoleName[];
  capabilities: string[];
}

interface AuthorizationRow {
  role: MembershipRoleName;
  capability: string | null;
}

/**
 * Experto en los permisos efectivos (RF-06): se recalculan en cada petición
 * desde la BD, así una revocación, un vencimiento o un cambio en las
 * capacidades de un rol aplican de inmediato, sin caché que invalidar.
 */
@Injectable()
export class EffectiveAuthorizationService {
  constructor(private readonly dataSource: DataSource) {}

  async forMembership(
    membershipId: string,
    today: string = todayInColombia(),
  ): Promise<EffectiveAuthorization> {
    const rows: AuthorizationRow[] = await this.dataSource
      .createQueryBuilder()
      .select('mr.role', 'role')
      .addSelect('c.key', 'capability')
      .from('membership_roles', 'mr')
      .innerJoin('roles', 'r', 'r.code = mr.role AND r.is_active')
      .leftJoin('role_capabilities', 'rc', 'rc.role_code = r.code')
      .leftJoin('capabilities', 'c', 'c.id = rc.capability_id')
      .where('mr.membership_id = :membershipId', { membershipId })
      .andWhere(effectiveAssignmentSql('mr'), { effectiveOn: today })
      .orderBy('r.sort_order', 'ASC')
      .addOrderBy('c.key', 'ASC')
      .getRawMany();
    return unionOf(rows);
  }
}

export function unionOf(
  rows: readonly AuthorizationRow[],
): EffectiveAuthorization {
  const roles = new Set<MembershipRoleName>();
  const capabilities = new Set<string>();
  for (const { role, capability } of rows) {
    roles.add(role);
    if (capability) capabilities.add(capability);
  }
  return { roles: [...roles], capabilities: [...capabilities].sort() };
}
