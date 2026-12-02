import { todayInColombia } from '../../utils/colombia-date';
import {
  type MembershipRole,
  RoleAssignmentStatus,
} from './entities/membership-role.entity';

/**
 * Estado que ve el usuario. «Programada» y «vencida» no se guardan: salen de
 * comparar la vigencia con la fecha de hoy en Colombia, así un rol temporal
 * deja de otorgar permisos el día siguiente a su fin sin ningún proceso.
 */
export type RoleAssignmentDisplayStatus =
  'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'REVOKED';

type Period = Pick<MembershipRole, 'status' | 'startsOn' | 'endsOn'>;

export function assignmentDisplayStatus(
  { status, startsOn, endsOn }: Period,
  today: string = todayInColombia(),
): RoleAssignmentDisplayStatus {
  if (status === RoleAssignmentStatus.Revoked) return 'REVOKED';
  if (startsOn > today) return 'SCHEDULED';
  if (endsOn !== null && endsOn < today) return 'EXPIRED';
  return 'ACTIVE';
}

/** Otorga permisos hoy: activa y dentro de su vigencia. */
export const isEffective = (
  assignment: Period,
  today: string = todayInColombia(),
): boolean => assignmentDisplayStatus(assignment, today) === 'ACTIVE';

/** Ocupa el cupo del rol: activa y aún no vencida (vigente o programada). */
export const isCurrent = (
  assignment: Period,
  today: string = todayInColombia(),
): boolean => {
  const status = assignmentDisplayStatus(assignment, today);
  return status === 'ACTIVE' || status === 'SCHEDULED';
};

/** Parámetro con el que se evalúa `effectiveAssignmentSql`. */
export const EFFECTIVE_ON_PARAM = 'effectiveOn';

/**
 * Condición SQL de asignación vigente para el alias de `membership_roles`
 * indicado. Se acompaña de `{ [EFFECTIVE_ON_PARAM]: todayInColombia() }`.
 */
export const effectiveAssignmentSql = (alias: string): string =>
  `${alias}.status = '${RoleAssignmentStatus.Active}' AND ${alias}.starts_on <= :${EFFECTIVE_ON_PARAM} AND (${alias}.ends_on IS NULL OR ${alias}.ends_on >= :${EFFECTIVE_ON_PARAM})`;

/**
 * `EXISTS` de una asignación vigente, de un rol activo del catálogo, para la
 * membresía del alias dado. Con `rolesParam`, limita a esos roles.
 */
export const effectiveRoleExistsSql = (
  membershipAlias: string,
  rolesParam?: string,
): string =>
  `EXISTS (SELECT 1 FROM membership_roles er JOIN roles erc ON erc.code = er.role AND erc.is_active WHERE er.membership_id = ${membershipAlias}.id AND ${effectiveAssignmentSql('er')}${
    rolesParam ? ` AND er.role IN (:...${rolesParam})` : ''
  })`;

export const effectiveOnParams = (
  today: string = todayInColombia(),
): Record<string, string> => ({ [EFFECTIVE_ON_PARAM]: today });
