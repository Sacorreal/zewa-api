import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { PaginatedView } from '../../../shared/http/pagination.dto';
import { containsPattern } from '../../../utils/like';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { propertyLocationSearchSql } from '../../properties/property-location-sql';
import type { ListPetsQueryDto, PetDto } from '../dto/pet.dto';
import { PropertyPet } from '../entities/property-pet.entity';
import {
  propertyReferenceOf,
  RECORD_ALIAS,
  UnitRecordReader,
} from '../unit-records/unit-records-query';
import { type UnitRecordKind, UnitRecords } from '../unit-records/unit-records';
import { toPetValues } from './pet-values';
import type { PetView } from '../unit-records/unit-records.views';

const PET_KIND: UnitRecordKind<PropertyPet> = {
  entity: PropertyPet,
  entityType: AuditEntityType.PropertyPet,
  actions: {
    added: AuditAction.PropertyPetAdded,
    updated: AuditAction.PropertyPetUpdated,
    removed: AuditAction.PropertyPetRemoved,
  },
  notFound: 'La mascota no está registrada en el conjunto.',
};

/** Mascotas de las unidades del conjunto (cero o más por unidad). */
@Injectable()
export class PetsService {
  private readonly reader: UnitRecordReader<PropertyPet, PetView>;

  constructor(
    dataSource: DataSource,
    private readonly records: UnitRecords,
  ) {
    this.reader = new UnitRecordReader(
      dataSource.getRepository(PropertyPet),
      toPetView,
    );
  }

  forProperty(tenantId: string, propertyId: string): Promise<PetView[]> {
    return this.reader.forProperty(tenantId, propertyId);
  }

  list(
    tenantId: string,
    query: ListPetsQueryDto,
  ): Promise<PaginatedView<PetView>> {
    const builder = this.reader.query(tenantId);
    if (query.search) {
      builder.andWhere(
        `(${RECORD_ALIAS}.name ILIKE :search
          OR ${RECORD_ALIAS}.breed ILIKE :search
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
    dto: PetDto,
    actor: AuditActor,
  ): Promise<PetView> {
    const id = await this.records.add(
      PET_KIND,
      tenantId,
      propertyId,
      toPetValues(dto),
      actor,
    );
    return this.reader.one(tenantId, id);
  }

  async update(
    tenantId: string,
    id: string,
    dto: PetDto,
    actor: AuditActor,
  ): Promise<PetView> {
    await this.records.update(PET_KIND, tenantId, id, toPetValues(dto), actor);
    return this.reader.one(tenantId, id);
  }

  remove(tenantId: string, id: string, actor: AuditActor): Promise<void> {
    return this.records.remove(PET_KIND, tenantId, id, actor);
  }
}

function toPetView(pet: PropertyPet): PetView {
  return {
    id: pet.id,
    kind: pet.kind,
    breed: pet.breed,
    name: pet.name,
    quantity: pet.quantity,
    property: propertyReferenceOf(pet),
  };
}
