import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import type { PaginatedView } from '../../../shared/http/pagination.dto';
import { containsPattern } from '../../../utils/like';
import { propertyLocationSearchSql } from '../../properties/property-location-sql';
import type { ListVehiclesQueryDto, VehicleDto } from '../dto/vehicle.dto';
import { PropertyVehicle } from '../entities/property-vehicle.entity';
import {
  propertyReferenceOf,
  RECORD_ALIAS,
  UnitRecordReader,
} from '../unit-records/unit-records-query';
import { type UnitRecordKind, UnitRecords } from '../unit-records/unit-records';
import { toVehicleValues } from './vehicle-values';
import type { VehicleView } from '../unit-records/unit-records.views';
import { VehiclePlates } from './vehicle-plates';

/** Vehículos de las unidades del conjunto (cero o más por unidad). */
@Injectable()
export class VehiclesService {
  private readonly kind: UnitRecordKind<PropertyVehicle>;
  private readonly reader: UnitRecordReader<PropertyVehicle, VehicleView>;

  constructor(
    dataSource: DataSource,
    private readonly records: UnitRecords,
    plates: VehiclePlates,
  ) {
    this.kind = {
      entity: PropertyVehicle,
      entityType: AuditEntityType.PropertyVehicle,
      actions: {
        added: AuditAction.PropertyVehicleAdded,
        updated: AuditAction.PropertyVehicleUpdated,
        removed: AuditAction.PropertyVehicleRemoved,
      },
      notFound: 'El vehículo no está registrado en el conjunto.',
      assertWritable: (manager, tenantId, { plate }, exceptId) =>
        plates.assertAvailable(manager, tenantId, plate, exceptId),
    };
    this.reader = new UnitRecordReader(
      dataSource.getRepository(PropertyVehicle),
      toVehicleView,
    );
  }

  forProperty(tenantId: string, propertyId: string): Promise<VehicleView[]> {
    return this.reader.forProperty(tenantId, propertyId);
  }

  list(
    tenantId: string,
    query: ListVehiclesQueryDto,
  ): Promise<PaginatedView<VehicleView>> {
    const builder = this.reader.query(tenantId);
    if (query.search) {
      builder.andWhere(
        `(${RECORD_ALIAS}.plate ILIKE :search
          OR ${RECORD_ALIAS}.brand ILIKE :search
          OR ${RECORD_ALIAS}.color ILIKE :search
          OR ${propertyLocationSearchSql()})`,
        { search: containsPattern(query.search) },
      );
    }
    if (query.kind) {
      builder.andWhere(`${RECORD_ALIAS}.kind = :kind`, { kind: query.kind });
    }
    return this.reader.page(builder, query);
  }

  async add(
    tenantId: string,
    propertyId: string,
    dto: VehicleDto,
    actor: AuditActor,
  ): Promise<VehicleView> {
    const id = await this.records.add(
      this.kind,
      tenantId,
      propertyId,
      toVehicleValues(dto),
      actor,
    );
    return this.reader.one(tenantId, id);
  }

  async update(
    tenantId: string,
    id: string,
    dto: VehicleDto,
    actor: AuditActor,
  ): Promise<VehicleView> {
    await this.records.update(
      this.kind,
      tenantId,
      id,
      toVehicleValues(dto),
      actor,
    );
    return this.reader.one(tenantId, id);
  }

  remove(tenantId: string, id: string, actor: AuditActor): Promise<void> {
    return this.records.remove(this.kind, tenantId, id, actor);
  }
}

function toVehicleView(vehicle: PropertyVehicle): VehicleView {
  return {
    id: vehicle.id,
    kind: vehicle.kind,
    brand: vehicle.brand,
    model: vehicle.model,
    color: vehicle.color,
    plate: vehicle.plate,
    property: propertyReferenceOf(vehicle),
  };
}
