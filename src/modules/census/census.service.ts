import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { normalizeEmail } from '../../utils/email';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { assertNotSeatedOnCouncil } from '../council/council-seat-guard';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import { PropertyOccupant } from '../properties/entities/property-occupant.entity';
import {
  RELATION_BLOCKED_BY_OCCUPANCY,
  relationAllowedBy,
} from '../properties/household-rules';
import { PropertiesQueryService } from '../properties/properties-query.service';
import type { OccupantView } from '../properties/properties.views';
import { CensusQueryService } from './census-query.service';
import {
  CensusWriter,
  toMemberProfile,
  toOccupantDetails,
} from './census-writer';
import type {
  RegisterOccupantDto,
  UpdateOccupantDto,
} from './dto/occupant.dto';
import { relationDetailsError } from './occupant-relation-rules';

/** Registro manual de propietarios, arrendatarios y residentes de un inmueble. */
@Injectable()
export class CensusService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly writer: CensusWriter,
    private readonly properties: PropertiesQueryService,
    private readonly queries: CensusQueryService,
  ) {}

  async register(
    tenantId: string,
    propertyId: string,
    dto: RegisterOccupantDto,
    actor: AuditActor,
  ): Promise<OccupantView> {
    assertRelationDetails(dto.relation, dto);
    const occupantId = await this.dataSource.transaction(async (manager) => {
      const property = await this.properties.findOrFail(
        tenantId,
        propertyId,
        manager,
      );
      if (!relationAllowedBy(property.occupancy, dto.relation)) {
        throw new ConflictException(
          RELATION_BLOCKED_BY_OCCUPANCY[dto.relation],
        );
      }
      await assertNotRegistered(manager, propertyId, dto);

      const registered = await this.writer.register(
        tenantId,
        [
          {
            propertyId,
            relation: dto.relation,
            email: dto.email,
            profile: toMemberProfile(dto),
            details: toOccupantDetails(dto),
          },
        ],
        actor,
        manager,
      );
      const occupant = registered.find(
        ({ relation }) => relation === dto.relation,
      );
      if (!occupant) throw new Error('La relación registrada no se encontró.');
      await this.record(manager, actor, tenantId, occupant, {
        action: AuditAction.OccupantRegistered,
        newValues: relationValues(occupant),
      });
      return occupant.id;
    });
    return this.queries.view(tenantId, occupantId);
  }

  /** Los datos personales son de la persona en el conjunto (todas sus relaciones); los de la relación, solo de esta. */
  async update(
    tenantId: string,
    id: string,
    dto: UpdateOccupantDto,
    actor: AuditActor,
  ): Promise<OccupantView> {
    await this.dataSource.transaction(async (manager) => {
      const occupant = await this.queries.findOrFail(tenantId, id, manager);
      assertRelationDetails(occupant.relation, dto);
      await this.writer.update(
        occupant,
        toMemberProfile(dto),
        toOccupantDetails(dto),
        manager,
      );
      await this.record(manager, actor, tenantId, occupant, {
        action: AuditAction.OccupantUpdated,
        newValues: { membershipId: occupant.membershipId },
      });
    });
    return this.queries.view(tenantId, id);
  }

  async remove(tenantId: string, id: string, actor: AuditActor): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const occupant = await this.queries.findOrFail(tenantId, id, manager);
      await assertNotSeatedOnCouncil(manager, occupant);
      await this.writer.unregister(occupant, actor, manager);
      await this.record(manager, actor, tenantId, occupant, {
        action: AuditAction.OccupantRemoved,
        previousValues: relationValues(occupant),
      });
    });
  }

  private record(
    manager: EntityManager,
    { actorUserId, meta }: AuditActor,
    tenantId: string,
    occupant: PropertyOccupant,
    entry: {
      action: AuditAction;
      previousValues?: AuditValues;
      newValues?: AuditValues;
    },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId,
        entityType: AuditEntityType.PropertyOccupant,
        entityId: occupant.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}

/** La auditoría guarda identificadores, nunca datos personales. */
function relationValues(occupant: PropertyOccupant): AuditValues {
  return {
    propertyId: occupant.propertyId,
    membershipId: occupant.membershipId,
    relation: occupant.relation,
  };
}

function assertRelationDetails(
  ...args: Parameters<typeof relationDetailsError>
): void {
  const error = relationDetailsError(...args);
  if (error) throw new BadRequestException(error.message);
}

async function assertNotRegistered(
  manager: EntityManager,
  propertyId: string,
  { email, relation }: RegisterOccupantDto,
): Promise<void> {
  const exists = await manager
    .getRepository(PropertyOccupant)
    .createQueryBuilder('occupant')
    .innerJoin('occupant.membership', 'membership')
    .innerJoin('membership.user', 'user')
    .where('occupant.property_id = :propertyId', { propertyId })
    .andWhere('occupant.relation = :relation', { relation })
    .andWhere('user.email = :email', { email: normalizeEmail(email) })
    .getExists();
  if (exists) {
    throw new ConflictException(
      'Esa persona ya está registrada en el inmueble con la misma relación.',
    );
  }
}
