import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { UpdatePropertyDto } from './dto/property.dto';
import {
  PropertyOccupant,
  PropertyRelation,
} from './entities/property-occupant.entity';
import { Property, PropertyOccupancy } from './entities/property.entity';
import { PropertiesQueryService } from './properties-query.service';
import type { PropertyDetailView } from './properties.views';

/**
 * Datos del inmueble que completa el administrador: coeficiente y ocupación.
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
      const changes = {
        coefficient: keepIfOmitted(dto.coefficient, property.coefficient),
        monthlyFee: keepIfOmitted(dto.monthlyFee, property.monthlyFee),
        occupancy: dto.occupancy ?? property.occupancy,
      };
      if (changes.occupancy !== PropertyOccupancy.Leased) {
        await assertWithoutLessees(manager, property.id);
      }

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

/** Solo un inmueble arrendado puede tener arrendatarios. */
export async function assertWithoutLessees(
  manager: EntityManager,
  propertyId: string,
): Promise<void> {
  const hasLessees = await manager
    .getRepository(PropertyOccupant)
    .existsBy({ propertyId, relation: PropertyRelation.Lessee });
  if (hasLessees) {
    throw new ConflictException(
      'El inmueble tiene arrendatarios registrados; retíralos antes de cambiar la ocupación.',
    );
  }
}
