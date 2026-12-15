import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DataSource,
  type DeepPartial,
  type EntityManager,
  type EntityTarget,
} from 'typeorm';
import type { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import { PropertiesQueryService } from '../../properties/properties-query.service';
import type { PropertyCensusRecord } from '../entities/property-census-record.entity';

/** Lo editable de un registro de la unidad (sin identificación ni fechas). */
export type UnitRecordValues<E extends PropertyCensusRecord> = Omit<
  E,
  keyof PropertyCensusRecord | 'property'
>;

/**
 * Cómo se escribe un tipo de registro de la unidad (vehículos, mascotas):
 * entidad, auditoría y una verificación opcional antes de guardar.
 */
export interface UnitRecordKind<E extends PropertyCensusRecord> {
  entity: EntityTarget<E>;
  entityType: AuditEntityType;
  actions: { added: AuditAction; updated: AuditAction; removed: AuditAction };
  notFound: string;
  /** Lanza si los valores chocan con otros registros (`exceptId` al editar). */
  assertWritable?: (
    manager: EntityManager,
    tenantId: string,
    values: UnitRecordValues<E>,
    exceptId: string | null,
  ) => Promise<void>;
}

/**
 * Alta, edición y retiro de los registros del censo que pertenecen a la
 * unidad, en una transacción con su auditoría. La auditoría guarda
 * identificadores y la clase del registro, nunca placas ni nombres.
 */
@Injectable()
export class UnitRecords {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly properties: PropertiesQueryService,
  ) {}

  add<E extends PropertyCensusRecord>(
    kind: UnitRecordKind<E>,
    tenantId: string,
    propertyId: string,
    values: UnitRecordValues<E>,
    actor: AuditActor,
  ): Promise<string> {
    return this.dataSource.transaction(async (manager) => {
      await this.properties.findOrFail(tenantId, propertyId, manager);
      await kind.assertWritable?.(manager, tenantId, values, null);
      const repository = manager.getRepository(kind.entity);
      const saved = await repository.save(
        repository.create({
          ...values,
          tenantId,
          propertyId,
        } as DeepPartial<E>),
      );
      await this.record(manager, kind, actor, saved, {
        action: kind.actions.added,
        newValues: { propertyId, kind: (values as { kind?: unknown }).kind },
      });
      return saved.id;
    });
  }

  update<E extends PropertyCensusRecord>(
    kind: UnitRecordKind<E>,
    tenantId: string,
    id: string,
    values: UnitRecordValues<E>,
    actor: AuditActor,
  ): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const record = await this.findOrFail(kind, tenantId, id, manager);
      await kind.assertWritable?.(manager, tenantId, values, id);
      const repository = manager.getRepository(kind.entity);
      await repository.save(repository.merge(record, values as DeepPartial<E>));
      await this.record(manager, kind, actor, record, {
        action: kind.actions.updated,
        newValues: { propertyId: record.propertyId },
      });
    });
  }

  remove<E extends PropertyCensusRecord>(
    kind: UnitRecordKind<E>,
    tenantId: string,
    id: string,
    actor: AuditActor,
  ): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const record = await this.findOrFail(kind, tenantId, id, manager);
      await manager.getRepository(kind.entity).delete(record.id);
      await this.record(manager, kind, actor, record, {
        action: kind.actions.removed,
        previousValues: { propertyId: record.propertyId },
      });
    });
  }

  /** Registro del conjunto o 404 (nunca revela registros de otro conjunto). */
  async findOrFail<E extends PropertyCensusRecord>(
    kind: UnitRecordKind<E>,
    tenantId: string,
    id: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<E> {
    const record = await manager
      .getRepository(kind.entity)
      .createQueryBuilder('record')
      .where('record.tenant_id = :tenantId AND record.id = :id', {
        tenantId,
        id,
      })
      .getOne();
    if (!record) throw new NotFoundException(kind.notFound);
    return record;
  }

  private record<E extends PropertyCensusRecord>(
    manager: EntityManager,
    kind: UnitRecordKind<E>,
    { actorUserId, meta }: AuditActor,
    record: PropertyCensusRecord,
    entry: {
      action: AuditAction;
      previousValues?: Record<string, unknown>;
      newValues?: Record<string, unknown>;
    },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId: record.tenantId,
        entityType: kind.entityType,
        entityId: record.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}
