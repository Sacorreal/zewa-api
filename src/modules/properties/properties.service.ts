import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { PropertyDto, UpdatePropertyDto } from './dto/property.dto';
import {
  PropertyOccupant,
  PropertyRelation,
} from './entities/property-occupant.entity';
import {
  Property,
  PROPERTY_UNIQUE,
  PropertyOccupancy,
} from './entities/property.entity';
import { PropertiesQueryService } from './properties-query.service';
import type { PropertyDetailView } from './properties.views';

const duplicatePropertyError = ({ tower, unit }: PropertyDto) =>
  new ConflictException(`Ya existe el inmueble ${tower} - ${unit}.`);

/** Alta, edición y retiro de inmuebles, cada uno con su auditoría. */
@Injectable()
export class PropertiesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly queries: PropertiesQueryService,
  ) {}

  async create(
    tenantId: string,
    dto: PropertyDto,
    actor: AuditActor,
  ): Promise<PropertyDetailView> {
    const property = await this.translateDuplicate(dto, () =>
      this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(Property);
        const created = await repository.save(
          repository.create({
            tenantId,
            tower: dto.tower,
            unit: dto.unit,
            coefficient: dto.coefficient,
          }),
        );
        await this.record(manager, actor, tenantId, created.id, {
          action: AuditAction.PropertyCreated,
          newValues: auditableValues(created),
        });
        return created;
      }),
    );
    return this.queries.detail(tenantId, property.id);
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdatePropertyDto,
    actor: AuditActor,
  ): Promise<PropertyDetailView> {
    await this.translateDuplicate(dto, () =>
      this.dataSource.transaction(async (manager) => {
        const property = await this.queries.findOrFail(tenantId, id, manager);
        const occupancy = dto.occupancy ?? property.occupancy;
        if (occupancy !== PropertyOccupancy.Leased) {
          await assertWithoutLessees(manager, property.id);
        }

        const changes = {
          tower: dto.tower,
          unit: dto.unit,
          coefficient: dto.coefficient,
          occupancy,
        };
        await manager.getRepository(Property).update(property.id, changes);
        await this.record(manager, actor, tenantId, property.id, {
          action: AuditAction.PropertyUpdated,
          previousValues: auditableValues(property),
          newValues: auditableValues(changes),
        });
      }),
    );
    return this.queries.detail(tenantId, id);
  }

  async remove(tenantId: string, id: string, actor: AuditActor): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const property = await this.queries.findOrFail(tenantId, id, manager);
      const hasOccupants = await manager
        .getRepository(PropertyOccupant)
        .existsBy({ propertyId: property.id });
      if (hasOccupants) {
        throw new ConflictException(
          'El inmueble tiene personas registradas; retíralas antes de eliminarlo.',
        );
      }
      await manager.getRepository(Property).delete(property.id);
      await this.record(manager, actor, tenantId, property.id, {
        action: AuditAction.PropertyDeleted,
        previousValues: auditableValues(property),
      });
    });
  }

  private record(
    manager: EntityManager,
    { actorUserId, meta }: AuditActor,
    tenantId: string,
    propertyId: string,
    entry: Pick<
      Parameters<AuditService['record']>[0],
      'action' | 'previousValues' | 'newValues'
    >,
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId,
        entityType: AuditEntityType.Property,
        entityId: propertyId,
        meta,
        ...entry,
      },
      manager,
    );
  }

  private async translateDuplicate<T>(
    dto: PropertyDto,
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (isUniqueViolation(error, PROPERTY_UNIQUE)) {
        throw duplicatePropertyError(dto);
      }
      throw error;
    }
  }
}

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

function auditableValues(
  property: Partial<
    Pick<Property, 'tower' | 'unit' | 'coefficient' | 'occupancy'>
  >,
) {
  return {
    tower: property.tower,
    unit: property.unit,
    coefficient: property.coefficient,
    occupancy: property.occupancy ?? null,
  };
}
