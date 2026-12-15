import type { Repository, SelectQueryBuilder } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
  type PaginationQueryDto,
} from '../../../shared/http/pagination.dto';
import type { Property } from '../../properties/entities/property.entity';
import type { PropertyReferenceView } from '../../properties/properties.views';
import type { PropertyCensusRecord } from '../entities/property-census-record.entity';

export const RECORD_ALIAS = 'record';

export function propertyReferenceOf({
  property,
}: PropertyCensusRecord & { property?: Property }): PropertyReferenceView {
  if (!property) throw new Error('El registro requiere su inmueble.');
  return { id: property.id, section: property.section, unit: property.unit };
}

/**
 * Lecturas de un tipo de registro de la unidad, siempre acotadas al conjunto
 * y en el orden de la estructura (agrupación, unidad y fecha de registro).
 */
export class UnitRecordReader<E extends PropertyCensusRecord, V> {
  constructor(
    private readonly repository: Repository<E>,
    private readonly toView: (record: E) => V,
  ) {}

  /** Consulta base (alias `record`, con `property` unido) para filtrar. */
  query(tenantId: string): SelectQueryBuilder<E> {
    return this.repository
      .createQueryBuilder(RECORD_ALIAS)
      .innerJoinAndSelect(`${RECORD_ALIAS}.property`, 'property')
      .where(`${RECORD_ALIAS}.tenant_id = :tenantId`, { tenantId });
  }

  async forProperty(tenantId: string, propertyId: string): Promise<V[]> {
    const records = await inUnitOrder(
      this.query(tenantId).andWhere(
        `${RECORD_ALIAS}.property_id = :propertyId`,
        { propertyId },
      ),
    ).getMany();
    return records.map(this.toView);
  }

  async one(tenantId: string, id: string): Promise<V> {
    const record = await this.query(tenantId)
      .andWhere(`${RECORD_ALIAS}.id = :id`, { id })
      .getOneOrFail();
    return this.toView(record);
  }

  async page(
    builder: SelectQueryBuilder<E>,
    query: PaginationQueryDto,
  ): Promise<PaginatedView<V>> {
    const [records, total] = await inUnitOrder(builder)
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();
    return {
      items: records.map(this.toView),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
}

const inUnitOrder = <E extends PropertyCensusRecord>(
  builder: SelectQueryBuilder<E>,
): SelectQueryBuilder<E> =>
  builder
    .orderBy('property.section', 'ASC', 'NULLS FIRST')
    .addOrderBy('property.unit', 'ASC')
    .addOrderBy(`${RECORD_ALIAS}.createdAt`, 'ASC')
    .addOrderBy(`${RECORD_ALIAS}.id`, 'ASC');
