import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import {
  PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import { findTenantProperty } from '../properties/find-tenant-property';
import { compareByProperty } from '../properties/property-key';
import { InvitationsService } from '../invitations/invitations.service';
import { accountStatusOf, hasActiveAccount } from './council-member-account';
import { displayStatus } from './council-member-rules';
import {
  CouncilMember,
  CouncilMemberStatus,
  SEATED_STATUSES,
} from './entities/council-member.entity';
import {
  type CouncilCandidateView,
  type CouncilMemberView,
  toCouncilMemberView,
} from './council.views';
import { memberDisplayName } from '../users/member-display-name';

const MEMBER_NOT_FOUND = 'El nombramiento no existe en este conjunto.';

const MEMBER_VIEW_RELATIONS = {
  property: true,
  membership: { user: true },
} as const;

/** Lecturas del consejo de administración del conjunto de la sesión. */
@Injectable()
export class CouncilQueryService {
  constructor(
    @InjectRepository(CouncilMember)
    private readonly members: Repository<CouncilMember>,
    private readonly dataSource: DataSource,
    private readonly invitations: InvitationsService,
  ) {}

  /** Consejo vigente (por agrupación y unidad) o, con `history`, todos los nombramientos (recientes primero). */
  async list(tenantId: string, history = false): Promise<CouncilMemberView[]> {
    const members = await this.members.find({
      where: {
        tenantId,
        ...(history ? {} : { status: In(SEATED_STATUSES) }),
      },
      relations: MEMBER_VIEW_RELATIONS,
      order: { createdAt: 'DESC' },
    });
    if (!history) {
      members.sort((a, b) => compareByProperty(a.property!, b.property!));
    }
    return this.toViews(members);
  }

  /** Miembros que aceptaron su nombramiento: el universo de convocados y firmantes de las sesiones. */
  activeMembers(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<CouncilMember[]> {
    const repository = manager?.getRepository(CouncilMember) ?? this.members;
    return repository.find({
      where: { tenantId, status: CouncilMemberStatus.Active },
      order: { memberName: 'ASC' },
    });
  }

  /** Miembros activos con lo que exige el login (cuenta activa con contraseña). */
  async activeMemberAccounts(
    tenantId: string,
  ): Promise<{ member: CouncilMember; hasActiveAccount: boolean }[]> {
    const members = await this.members.find({
      where: { tenantId, status: CouncilMemberStatus.Active },
      relations: { membership: { user: true } },
      order: { memberName: 'ASC' },
    });
    return members.map((member) => ({
      member,
      hasActiveAccount: Boolean(
        member.membership?.user &&
        hasActiveAccount(member.membership.user, member.membership),
      ),
    }));
  }

  /** Nombramiento vigente (aceptado) de la persona en el consejo, si lo tiene. */
  seatOf(
    tenantId: string,
    membershipId: string,
  ): Promise<CouncilMember | null> {
    return this.members.findOneBy({
      tenantId,
      membershipId,
      status: CouncilMemberStatus.Active,
    });
  }

  async findOrFail(
    tenantId: string,
    id: string,
    manager?: EntityManager,
    lockForUpdate = false,
  ): Promise<CouncilMember> {
    const repository = manager?.getRepository(CouncilMember) ?? this.members;
    const member = await repository.findOne({
      where: { tenantId, id },
      ...(lockForUpdate
        ? { lock: { mode: 'pessimistic_write' as const } }
        : {}),
    });
    if (!member) throw new NotFoundException(MEMBER_NOT_FOUND);
    return member;
  }

  async view(tenantId: string, id: string): Promise<CouncilMemberView> {
    const member = await this.members.findOne({
      where: { tenantId, id },
      relations: MEMBER_VIEW_RELATIONS,
    });
    if (!member) throw new NotFoundException(MEMBER_NOT_FOUND);
    const [view] = await this.toViews([member]);
    return view;
  }

  /** Vistas con el estado de la cuenta de cada persona (última invitación incluida). */
  private async toViews(
    members: CouncilMember[],
  ): Promise<CouncilMemberView[]> {
    const membershipIds = members.flatMap(({ membershipId }) =>
      membershipId ? [membershipId] : [],
    );
    const invitations =
      await this.invitations.latestForMemberships(membershipIds);
    return members.map((member) => {
      const membership = member.membership;
      const accountStatus = membership?.user
        ? accountStatusOf(
            membership.user,
            membership,
            invitations.get(membership.id) ?? null,
          )
        : null;
      return toCouncilMemberView(member, accountStatus);
    });
  }

  /** Propietarios del inmueble, indicando quiénes ya ocupan un cupo del consejo. */
  async candidates(
    tenantId: string,
    propertyId: string,
  ): Promise<CouncilCandidateView[]> {
    const manager = this.dataSource.manager;
    await findTenantProperty(manager, tenantId, propertyId);

    const owners = await manager.getRepository(PropertyOccupant).find({
      where: { tenantId, propertyId, relation: PropertyRelation.Owner },
      relations: { membership: { user: true } },
    });
    const seated = await this.members.find({
      where: {
        tenantId,
        membershipId: In(owners.map(({ membershipId }) => membershipId)),
        status: In(SEATED_STATUSES),
      },
    });
    const byMembership = new Map(
      seated.map((member) => [member.membershipId, member]),
    );

    return owners
      .map((owner) => {
        const email = owner.membership?.user?.email ?? '';
        const appointment = byMembership.get(owner.membershipId);
        return {
          occupantId: owner.id,
          name: memberDisplayName(owner.membership!, email),
          email,
          censusStatus: owner.status,
          appointment: appointment
            ? {
                id: appointment.id,
                role: appointment.role,
                status: displayStatus(appointment),
              }
            : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }
}
