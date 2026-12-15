import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { UpdatePropertyDto } from './dto/property.dto';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property, type PropertyOccupancy } from './entities/property.entity';
import {
  OCCUPANCY_BLOCKED_BY_RELATION,
  relationAllowedBy,
} from './household-rules';
import { PropertiesQueryService } from './properties-query.service';
import type { PropertyDetailView } from './properties.views';
import { resolveAgency } from './property-agency';

/**
 * Datos del inmueble que completa el administrador: coeficiente, expensa
 * común, ocupación e inmobiliaria.
 * La ubicación (agrupación y unidad) pertenece a la estructura (`PropertyStructureService`).
 */
@Injectable()
export class PropertiesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly queries: PropertiesQueryService,
  ) {}

  async update(
    tenantId: string,
    id: string,
    dto: UpdatePropertyDto,
    actor: AuditActor,
  ): Promise<PropertyDetailView> {
    await this.dataSource.transaction(async (manager) => {
      const property = await this.queries.findOrFail(tenantId, id, manager);
      const resolved = resolveAgency(property, dto);
      if ('error' in resolved) throw new BadRequestException(resolved.error);
      const changes = {
        coefficient: keepIfOmitted(dto.coefficient, property.coefficient),
        monthlyFee: keepIfOmitted(dto.monthlyFee, property.monthlyFee),
        occupancy: dto.occupancy ?? property.occupancy,
        ...resolved.agency,
      };
      await assertOccupancyFitsHousehold(
        manager,
        property.id,
        changes.occupancy,
      );

      await manager.getRepository(Property).update(property.id, changes);
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.PropertyUpdated,
          entityType: AuditEntityType.Property,
          entityId: property.id,
          previousValues: {
            coefficient: property.coefficient,
            monthlyFee: property.monthlyFee,
            occupancy: property.occupancy,
            managedByAgency: property.managedByAgency,
            agencyName: property.agencyName,
          },
          newValues: changes,
          meta: actor.meta,
        },
        manager,
      );
    });
    return this.queries.detail(tenantId, id);
  }
}

/** Campo anulable del `PATCH`: sin enviar se conserva; `null` lo borra. */
const keepIfOmitted = <T>(sent: T | null | undefined, current: T | null) =>
  sent === undefined ? current : sent;

/** La ocupación nueva debe admitir a las personas ya registradas (ver `relationAllowedBy`). */
export async function assertOccupancyFitsHousehold(
  manager: EntityManager,
  propertyId: string,
  occupancy: PropertyOccupancy | null,
): Promise<void> {
  const relations = await manager
    .getRepository(PropertyOccupant)
    .createQueryBuilder('occupant')
    .select('DISTINCT occupant.relation', 'relation')
    .where('occupant.property_id = :propertyId', { propertyId })
    .getRawMany<Pick<PropertyOccupant, 'relation'>>();
  const blocked = relations.find(
    ({ relation }) => !relationAllowedBy(occupancy, relation),
  );
  if (blocked) {
    throw new ConflictException(
      OCCUPANCY_BLOCKED_BY_RELATION[blocked.relation],
    );
  }
}
