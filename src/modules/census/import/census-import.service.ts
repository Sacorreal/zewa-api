import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { chunked } from '../../../utils/chunked';
import {
  buildCsvTemplate,
  CsvValidationException,
  parseCsv,
} from '../../../shared/csv';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import {
  PropertyOccupant,
  type PropertyRelation,
} from '../../properties/entities/property-occupant.entity';
import { Property } from '../../properties/entities/property.entity';
import { propertyKey } from '../../properties/property-key';
import type { UnitLocationCsv } from '../../properties/unit-location/unit-location-csv';
import { UnitLocationSchemes } from '../../properties/unit-location/unit-location-schemes';
import { UsersService } from '../../users/users.service';
import { CensusWriter } from '../census-writer';
import type { PropertyCensusRecord } from '../entities/property-census-record.entity';
import { PropertyPet } from '../entities/property-pet.entity';
import { PropertyVehicle } from '../entities/property-vehicle.entity';
import type { UnitRecordValues } from '../unit-records/unit-records';
import { VehiclePlates } from '../vehicles/vehicle-plates';
import { censusCsvColumns, readCensusRows } from './census-csv';
import {
  type CensusImportContext,
  type CensusImportPlan,
  planCensusImport,
} from './census-import.plan';

export interface CensusImportResultView {
  /** Relaciones de personas nuevas. */
  created: number;
  /** Relaciones de personas que ya existían (datos actualizados). */
  updated: number;
  /** Vehículos registrados en las unidades del archivo. */
  vehicles: number;
  /** Mascotas registradas en las unidades del archivo. */
  pets: number;
}

/**
 * Carga masiva del censo (una fila por registro): valida el archivo completo
 * contra la estructura del conjunto y, si no hay errores, en una transacción
 * fija ocupación e inmobiliaria, registra a las personas en PENDING y
 * reemplaza vehículos y mascotas de las unidades que los traen.
 */
@Injectable()
export class CensusImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly writer: CensusWriter,
    private readonly schemes: UnitLocationSchemes,
    private readonly plates: VehiclePlates,
  ) {}

  async template(tenantId: string): Promise<Buffer> {
    return buildCsvTemplate(
      censusCsvColumns(await this.schemes.csvOf(tenantId)),
    );
  }

  async import(
    tenantId: string,
    content: Buffer,
    actor: AuditActor,
  ): Promise<CensusImportResultView> {
    const location = await this.schemes.csvOf(tenantId);
    const { rows, errors } = readCensusRows(
      parseCsv(content, censusCsvColumns(location)),
      location,
    );
    const { plan, errors: planErrors } = planCensusImport(
      rows,
      await this.loadContext(tenantId, location, rows),
    );
    errors.push(...planErrors);
    if (errors.length > 0) {
      errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
      throw new CsvValidationException(errors);
    }

    return this.dataSource.transaction(async (manager) => {
      const occupants = manager.getRepository(PropertyOccupant);
      const before = await occupants.countBy({ tenantId });

      await applyHouseholds(manager, tenantId, plan);
      await this.writer.register(tenantId, plan.entries, actor, manager);
      const vehicles = await replaceRecords(
        manager,
        PropertyVehicle,
        tenantId,
        plan.vehicles,
      );
      const pets = await replaceRecords(
        manager,
        PropertyPet,
        tenantId,
        plan.pets,
      );

      const created = (await occupants.countBy({ tenantId })) - before;
      const result = {
        created,
        updated: plan.entries.length - created,
        vehicles,
        pets,
      };
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.CensusImported,
          entityType: AuditEntityType.PropertyOccupant,
          newValues: { ...result, properties: plan.households.size },
          meta: actor.meta,
        },
        manager,
      );
      return result;
    });
  }

  private async loadContext(
    tenantId: string,
    location: UnitLocationCsv,
    rows: ReturnType<typeof readCensusRows>['rows'],
  ): Promise<CensusImportContext> {
    const manager = this.dataSource.manager;
    const properties = await manager
      .getRepository(Property)
      .findBy({ tenantId });
    const relations = await manager
      .getRepository(PropertyOccupant)
      .createQueryBuilder('occupant')
      .select('occupant.property_id', 'propertyId')
      .addSelect('occupant.relation', 'relation')
      .distinct(true)
      .where('occupant.tenant_id = :tenantId', { tenantId })
      .getRawMany<{ propertyId: string; relation: PropertyRelation }>();
    const emails = rows.flatMap(({ record }) =>
      record.type === 'PERSON' ? [record.value.email] : [],
    );

    return {
      properties: new Map(properties.map((p) => [propertyKey(p), p])),
      location,
      platformEmails: await this.users.findPlatformUserEmails(emails),
      registeredRelations: groupRelations(relations),
      registeredPlates: await this.plates.registered(manager, tenantId),
    };
  }
}

function groupRelations(
  rows: readonly { propertyId: string; relation: PropertyRelation }[],
): Map<string, Set<PropertyRelation>> {
  const byProperty = new Map<string, Set<PropertyRelation>>();
  for (const { propertyId, relation } of rows) {
    byProperty.set(
      propertyId,
      (byProperty.get(propertyId) ?? new Set()).add(relation),
    );
  }
  return byProperty;
}

async function applyHouseholds(
  manager: EntityManager,
  tenantId: string,
  { households }: CensusImportPlan,
): Promise<void> {
  const repository = manager.getRepository(Property);
  for (const { changes, propertyIds } of groupBySameChanges(households)) {
    for (const ids of chunked(propertyIds)) {
      await repository.update({ tenantId, id: In(ids) }, changes);
    }
  }
}

interface HouseholdGroup {
  changes: Partial<Property>;
  propertyIds: string[];
}

/** Agrupa las unidades que reciben los mismos cambios: una sentencia por grupo, no por unidad. */
function groupBySameChanges(
  households: CensusImportPlan['households'],
): HouseholdGroup[] {
  const groups = new Map<string, HouseholdGroup>();
  for (const [propertyId, { occupancy, agency }] of households) {
    const changes = { ...(occupancy && { occupancy }), ...agency };
    const key = JSON.stringify(changes);
    const group: HouseholdGroup = groups.get(key) ?? {
      changes,
      propertyIds: [],
    };
    group.propertyIds.push(propertyId);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Borra los registros de cada unidad presente y guarda los del archivo; devuelve cuántos guardó. */
async function replaceRecords<E extends PropertyCensusRecord>(
  manager: EntityManager,
  entity: new () => E,
  tenantId: string,
  byProperty: ReadonlyMap<string, readonly UnitRecordValues<E>[]>,
): Promise<number> {
  if (byProperty.size === 0) return 0;
  const repository = manager.getRepository(entity);
  for (const propertyIds of chunked([...byProperty.keys()])) {
    await repository
      .createQueryBuilder()
      .delete()
      .where('tenant_id = :tenantId', { tenantId })
      .andWhere('property_id IN (:...propertyIds)', { propertyIds })
      .execute();
  }
  const records = [...byProperty].flatMap(([propertyId, values]) =>
    values.map(
      (value) =>
        ({ ...value, tenantId, propertyId }) as QueryDeepPartialEntity<E>,
    ),
  );
  for (const chunk of chunked(records)) {
    await repository.insert(chunk);
  }
  return records.length;
}
