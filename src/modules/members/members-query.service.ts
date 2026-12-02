import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { StorageService } from '../../shared/storage';
import { todayInColombia } from '../../utils/colombia-date';
import { containsPattern } from '../../utils/like';
import { ROLE_POLICIES } from '../authorization/role-catalog';
import { displayStatus as councilDisplayStatus } from '../council/council-member-rules';
import { CouncilMember } from '../council/entities/council-member.entity';
import { PropertyOccupant } from '../properties/entities/property-occupant.entity';
import { compareByProperty } from '../properties/property-key';
import { ProxyAuthorizationsQueryService } from '../proxy-authorizations/proxy-authorizations-query.service';
import {
  MembershipRole,
  type MembershipRoleName,
} from '../users/entities/membership-role.entity';
import {
  Membership,
  MembershipStatus,
} from '../users/entities/membership.entity';
import type { User } from '../users/entities/user.entity';
import {
  assignmentDisplayStatus,
  effectiveAssignmentSql,
  effectiveOnParams,
  effectiveRoleExistsSql,
} from '../users/role-assignment-rules';
import { type ListMembersQueryDto, RoleMatch } from './dto/member.dto';
import { RoleAssignmentContract } from './entities/role-assignment-contract.entity';
import type {
  CouncilSeatComplementView,
  MemberDetailView,
  MemberSummaryView,
  OccupancyComplementView,
  RoleAssignmentView,
  RoleContractView,
} from './members.views';

export const MEMBER_NOT_FOUND = 'La persona no está vinculada a este conjunto.';

/** Orden de la ficha: vigentes y programadas primero, luego el historial. */
const ASSIGNMENT_ORDER = { ACTIVE: 0, SCHEDULED: 1, EXPIRED: 2, REVOKED: 3 };

/** Lecturas de «Roles y responsabilidades» del conjunto de la sesión. */
@Injectable()
export class MembersQueryService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Membership)
    private readonly memberships: Repository<Membership>,
    private readonly proxies: ProxyAuthorizationsQueryService,
    private readonly storage: StorageService,
  ) {}

  /** RF-10: filtra por roles vigentes (cualquiera o todos a la vez). */
  async list(
    tenantId: string,
    query: ListMembersQueryDto,
  ): Promise<PaginatedView<MemberSummaryView>> {
    const builder = this.memberships
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.user', 'user')
      .where('membership.tenantId = :tenantId', { tenantId })
      .setParameters(effectiveOnParams());

    if (query.status) {
      builder.andWhere('membership.status = :status', { status: query.status });
    } else {
      builder.andWhere('membership.status <> :revoked', {
        revoked: MembershipStatus.Revoked,
      });
    }
    if (query.search) {
      builder.andWhere(
        `(membership.first_name ILIKE :search
          OR membership.last_name ILIKE :search
          OR (membership.first_name || ' ' || membership.last_name) ILIKE :search
          OR user.email ILIKE :search
          OR membership.document_number ILIKE :search)`,
        { search: containsPattern(query.search) },
      );
    }
    const roles = query.roles ?? [];
    if (roles.length > 0 && query.match === RoleMatch.All) {
      roles.forEach((role, index) =>
        builder.andWhere(effectiveRoleExistsSql('membership', `role${index}`), {
          [`role${index}`]: [role],
        }),
      );
    } else if (roles.length > 0) {
      builder.andWhere(effectiveRoleExistsSql('membership', 'roles'), {
        roles,
      });
    }

    const [memberships, total] = await builder
      .orderBy('membership.last_name', 'ASC', 'NULLS LAST')
      .addOrderBy('membership.first_name', 'ASC', 'NULLS LAST')
      .addOrderBy('user.email', 'ASC')
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();

    const rolesByMembership = await this.effectiveRolesOf(
      memberships.map(({ id }) => id),
    );
    return {
      items: memberships.map((membership) =>
        toSummary(membership, rolesByMembership.get(membership.id) ?? []),
      ),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async detail(
    tenantId: string,
    membershipId: string,
    viewerMembershipId: string,
  ): Promise<MemberDetailView> {
    const membership = await this.memberships.findOne({
      where: { id: membershipId, tenantId },
      relations: { user: true },
    });
    if (!membership) throw new NotFoundException(MEMBER_NOT_FOUND);

    const today = todayInColombia();
    const [
      assignments,
      effective,
      occupancies,
      councilSeats,
      proxyAuthorizations,
    ] = await Promise.all([
      this.assignmentsOf(tenantId, membershipId, today),
      this.effectiveRolesOf([membershipId]),
      this.occupanciesOf(tenantId, membershipId),
      this.councilSeatsOf(tenantId, membershipId),
      this.proxies.forAttorney(tenantId, membershipId),
    ]);
    return {
      ...toSummary(membership, effective.get(membershipId) ?? []),
      self: membershipId === viewerMembershipId,
      assignments,
      complements: { occupancies, councilSeats, proxyAuthorizations },
    };
  }

  /** Membresía del conjunto (con bloqueo, dentro de una transacción) o 404. */
  async findOrFail(
    tenantId: string,
    membershipId: string,
    manager: EntityManager,
  ): Promise<Membership> {
    const membership = await manager.getRepository(Membership).findOne({
      where: { id: membershipId, tenantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!membership) throw new NotFoundException(MEMBER_NOT_FOUND);
    return membership;
  }

  /**
   * Asignación de una membresía del conjunto (con bloqueo) o 404: una
   * asignación de otro conjunto no existe para quien consulta (CA-05).
   */
  async findAssignmentOrFail(
    tenantId: string,
    assignmentId: string,
    manager: EntityManager,
  ): Promise<MembershipRole> {
    const assignment = await manager
      .getRepository(MembershipRole)
      .createQueryBuilder('assignment')
      .innerJoin('assignment.membership', 'membership')
      .where('assignment.id = :assignmentId', { assignmentId })
      .andWhere('membership.tenantId = :tenantId', { tenantId })
      .setLock('pessimistic_write', undefined, ['assignment'])
      .getOne();
    if (!assignment) {
      throw new NotFoundException(
        'La asignación de rol no existe en este conjunto.',
      );
    }
    return assignment;
  }

  /** Roles vigentes hoy (de roles activos del catálogo) por membresía. */
  async effectiveRolesOf(
    membershipIds: readonly string[],
  ): Promise<Map<string, MembershipRoleName[]>> {
    const result = new Map<string, MembershipRoleName[]>();
    if (membershipIds.length === 0) return result;
    const rows: { membershipId: string; role: MembershipRoleName }[] =
      await this.dataSource
        .createQueryBuilder()
        .select('mr.membership_id', 'membershipId')
        .addSelect('mr.role', 'role')
        .from('membership_roles', 'mr')
        .innerJoin('roles', 'r', 'r.code = mr.role AND r.is_active')
        .where('mr.membership_id IN (:...membershipIds)', { membershipIds })
        .andWhere(effectiveAssignmentSql('mr'), effectiveOnParams())
        .orderBy('r.sort_order', 'ASC')
        .getRawMany();
    for (const { membershipId, role } of rows) {
      result.set(membershipId, [...(result.get(membershipId) ?? []), role]);
    }
    return result;
  }

  private async assignmentsOf(
    tenantId: string,
    membershipId: string,
    today: string,
  ): Promise<RoleAssignmentView[]> {
    const assignments = await this.dataSource
      .getRepository(MembershipRole)
      .find({
        where: { membershipId },
        relations: { assignedBy: true, revokedBy: true },
        order: { createdAt: 'DESC' },
      });
    const contracts = await this.dataSource
      .getRepository(RoleAssignmentContract)
      .findBy({
        tenantId,
        membershipRoleId: In(assignments.map(({ id }) => id)),
      });
    const contractOf = new Map(contracts.map((c) => [c.membershipRoleId, c]));

    const views = await Promise.all(
      assignments.map(async (assignment) =>
        toAssignmentView(
          assignment,
          assignmentDisplayStatus(assignment, today),
          await this.contractView(tenantId, contractOf.get(assignment.id)),
        ),
      ),
    );
    return views.sort(
      (a, b) => ASSIGNMENT_ORDER[a.status] - ASSIGNMENT_ORDER[b.status],
    );
  }

  private async contractView(
    tenantId: string,
    contract: RoleAssignmentContract | undefined,
  ): Promise<RoleContractView | null> {
    if (!contract) return null;
    return {
      counterpartyType: contract.counterpartyType,
      counterpartyName: contract.counterpartyName,
      counterpartyTaxId: contract.counterpartyTaxId,
      subject: contract.subject,
      contractReference: contract.contractReference,
      documentName: contract.documentName,
      documentUrl: contract.documentKey
        ? await this.storage.getAccessUrl(
            tenantId,
            contract.documentKey,
            'private',
          )
        : null,
    };
  }

  private async occupanciesOf(
    tenantId: string,
    membershipId: string,
  ): Promise<OccupancyComplementView[]> {
    const occupants = await this.dataSource
      .getRepository(PropertyOccupant)
      .find({
        where: { tenantId, membershipId },
        relations: { property: true },
      });
    return occupants
      .sort((a, b) => compareByProperty(a.property!, b.property!))
      .map((occupant) => ({
        occupantId: occupant.id,
        relation: occupant.relation,
        status: occupant.status,
        property: {
          id: occupant.property!.id,
          section: occupant.property!.section,
          unit: occupant.property!.unit,
          coefficient: occupant.property!.coefficient,
        },
      }));
  }

  private async councilSeatsOf(
    tenantId: string,
    membershipId: string,
  ): Promise<CouncilSeatComplementView[]> {
    const seats = await this.dataSource.getRepository(CouncilMember).find({
      where: { tenantId, membershipId },
      relations: { property: true },
      order: { createdAt: 'DESC' },
    });
    return seats.map((seat) => ({
      id: seat.id,
      role: seat.role,
      status: councilDisplayStatus(seat),
      termStartsOn: seat.termStartsOn,
      termEndsOn: seat.termEndsOn,
      property: {
        id: seat.property!.id,
        section: seat.property!.section,
        unit: seat.property!.unit,
      },
    }));
  }
}

const userRef = (user: User | null | undefined) =>
  user ? { id: user.id, email: user.email } : null;

function toAssignmentView(
  assignment: MembershipRole,
  status: RoleAssignmentView['status'],
  contract: RoleContractView | null,
): RoleAssignmentView {
  const policy = ROLE_POLICIES[assignment.role];
  return {
    id: assignment.id,
    role: assignment.role,
    status,
    startsOn: assignment.startsOn,
    endsOn: assignment.endsOn,
    notes: assignment.notes,
    complement: policy.complement,
    managedBy: policy.manager,
    assignedBy: userRef(assignment.assignedBy),
    createdAt: assignment.createdAt,
    revokedAt: assignment.revokedAt,
    revokedBy: userRef(assignment.revokedBy),
    revocationReason: assignment.revocationReason,
    contract,
  };
}

function toSummary(
  membership: Membership,
  roles: MembershipRoleName[],
): MemberSummaryView {
  return {
    id: membership.id,
    userId: membership.userId,
    email: membership.user!.email,
    firstName: membership.firstName,
    lastName: membership.lastName,
    documentType: membership.documentType,
    documentNumber: membership.documentNumber,
    phone: membership.phone,
    status: membership.status,
    roles,
    createdAt: membership.createdAt,
  };
}
