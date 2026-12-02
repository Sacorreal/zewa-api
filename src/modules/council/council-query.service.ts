import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import {
  PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import { findTenantProperty } from '../properties/find-tenant-property';
import { compareByProperty } from '../properties/property-key';
import { displayStatus } from './council-member-rules';
import {
  CouncilMember,
  SEATED_STATUSES,
} from './entities/council-member.entity';
import {
  type CouncilCandidateView,
  type CouncilMemberView,
  toCouncilMemberView,
} from './council.views';
import { memberDisplayName } from '../users/member-display-name';

const MEMBER_NOT_FOUND = 'El nombramiento no existe en este conjunto.';

/** Lecturas del consejo de administración del conjunto de la sesión. */
@Injectable()
export class CouncilQueryService {
  constructor(
    @InjectRepository(CouncilMember)
    private readonly members: Repository<CouncilMember>,
    private readonly dataSource: DataSource,
  ) {}

  /** Consejo vigente (por agrupación y unidad) o, con `history`, todos los nombramientos (recientes primero). */
  async list(tenantId: string, history = false): Promise<CouncilMemberView[]> {
    const members = await this.members.find({
      where: {
        tenantId,
        ...(history ? {} : { status: In(SEATED_STATUSES) }),
      },
      relations: { property: true },
      order: { createdAt: 'DESC' },
    });
    if (!history) {
      members.sort((a, b) => compareByProperty(a.property!, b.property!));
    }
    return members.map(toCouncilMemberView);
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
      relations: { property: true },
    });
    if (!member) throw new NotFoundException(MEMBER_NOT_FOUND);
    return toCouncilMemberView(member);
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
