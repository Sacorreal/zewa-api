import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { containsPattern } from '../../utils/like';
import { PropertyOccupant } from '../properties/entities/property-occupant.entity';
import {
  OCCUPANT_VIEW_RELATIONS,
  toOccupantView,
} from '../properties/occupant-view';
import type { OccupantView } from '../properties/properties.views';
import { propertyLocationSearchSql } from '../properties/property-location-sql';
import type { ListCensusQueryDto } from './dto/occupant.dto';

const OCCUPANT_NOT_FOUND = 'La persona no está registrada en este inmueble.';

/** Lecturas del censo del conjunto de la sesión. */
@Injectable()
export class CensusQueryService {
  constructor(
    @InjectRepository(PropertyOccupant)
    private readonly occupants: Repository<PropertyOccupant>,
  ) {}

  async list(
    tenantId: string,
    query: ListCensusQueryDto,
  ): Promise<PaginatedView<OccupantView>> {
    const builder = this.occupants
      .createQueryBuilder('occupant')
      .innerJoinAndSelect('occupant.property', 'property')
      .innerJoinAndSelect('occupant.membership', 'membership')
      .innerJoinAndSelect('membership.user', 'user')
      .where('occupant.tenant_id = :tenantId', { tenantId });

    if (query.search) {
      builder.andWhere(
        `(membership.first_name ILIKE :search
          OR membership.last_name ILIKE :search
          OR (membership.first_name || ' ' || membership.last_name) ILIKE :search
          OR user.email ILIKE :search
          OR membership.document_number ILIKE :search
          OR ${propertyLocationSearchSql()})`,
        { search: containsPattern(query.search) },
      );
    }
    if (query.relation) {
      builder.andWhere('occupant.relation = :relation', {
        relation: query.relation,
      });
    }
    if (query.status) {
      builder.andWhere('occupant.status = :status', { status: query.status });
    }

    const [occupants, total] = await builder
      .orderBy('property.section', 'ASC', 'NULLS FIRST')
      .addOrderBy('property.unit', 'ASC')
      .addOrderBy('occupant.relation', 'ASC')
      .addOrderBy('membership.last_name', 'ASC')
      .addOrderBy('occupant.id', 'ASC')
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();

    return {
      items: occupants.map((occupant) => toOccupantView(occupant)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Relación del conjunto con su inmueble, persona y usuario, o 404. */
  async findOrFail(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<PropertyOccupant> {
    const repository =
      manager?.getRepository(PropertyOccupant) ?? this.occupants;
    const occupant = await repository.findOne({
      where: { tenantId, id },
      relations: OCCUPANT_VIEW_RELATIONS,
    });
    if (!occupant) throw new NotFoundException(OCCUPANT_NOT_FOUND);
    return occupant;
  }

  async view(tenantId: string, id: string): Promise<OccupantView> {
    return toOccupantView(await this.findOrFail(tenantId, id));
  }
}
