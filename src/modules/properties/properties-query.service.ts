import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { containsPattern } from '../../utils/like';
import type { ListPropertiesQueryDto } from './dto/property.dto';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property, type PropertyOccupancy } from './entities/property.entity';
import { OCCUPANT_VIEW_RELATIONS, toOccupantView } from './occupant-view';
import type {
  ParkingView,
  PropertiesSummaryView,
  PropertyDetailView,
  PropertyView,
} from './properties.views';
import { propertyLocationSearchSql } from './property-location-sql';
import {
  IS_CONFIRMED_SQL,
  joinOccupantCounts,
  LESSEES_SQL,
  OWNERS_SQL,
  type PropertyStatus,
  RESIDENTS_SQL,
  STATUS_SQL,
} from './property-status';

interface PropertyRow {
  id: string;
  section: string | null;
  unit: string;
  coefficient: string | null;
  parkings: ParkingView[];
  monthlyFee: string | null;
  occupancy: PropertyOccupancy | null;
  managedByAgency: boolean;
  agencyName: string | null;
  status: PropertyStatus;
  owners: number;
  lessees: number;
  residents: number;
}

interface SummaryRow {
  total: number;
  coefficientTotal: string;
  confirmed: number;
  withoutOwners: number;
}

/** Parqueaderos de la unidad en el orden de sus columnas (`numeric` en JSON llega como número). */
const PARKINGS_SQL = `COALESCE((
  SELECT json_agg(json_build_object('number', parking.number, 'coefficient', parking.coefficient) ORDER BY parking.position)
  FROM property_parkings parking
  WHERE parking.property_id = property.id
), '[]'::json)`;

export const PROPERTY_NOT_FOUND = 'El inmueble no existe.';

/** Lecturas de inmuebles, siempre acotadas al conjunto de la sesión. */
@Injectable()
export class PropertiesQueryService {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(PropertyOccupant)
    private readonly occupants: Repository<PropertyOccupant>,
  ) {}

  async list(
    tenantId: string,
    query: ListPropertiesQueryDto,
  ): Promise<PaginatedView<PropertyView>> {
    const builder = this.withCounts(tenantId);
    if (query.search) {
      builder.andWhere(propertyLocationSearchSql(), {
        search: containsPattern(query.search),
      });
    }
    if (query.status) {
      builder.andWhere(
        query.status === 'CONFIRMED'
          ? IS_CONFIRMED_SQL
          : `NOT ${IS_CONFIRMED_SQL}`,
      );
    }

    const total = await builder.getCount();
    const rows = await this.selectView(builder)
      .orderBy('LENGTH(property.section)', 'ASC', 'NULLS FIRST')
      .addOrderBy('property.section', 'ASC', 'NULLS FIRST')
      .addOrderBy('LENGTH(property.unit)', 'ASC')
      .addOrderBy('property.unit', 'ASC')
      .offset(pageOffset(query))
      .limit(query.pageSize)
      .getRawMany<PropertyRow>();

    return {
      items: rows.map(toPropertyView),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async summary(tenantId: string): Promise<PropertiesSummaryView> {
    const row = await this.withCounts(tenantId)
      .select('COUNT(*)::int', 'total')
      .addSelect('COALESCE(SUM(property.coefficient), 0)', 'coefficientTotal')
      .addSelect(
        `COUNT(*) FILTER (WHERE ${IS_CONFIRMED_SQL})::int`,
        'confirmed',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE ${OWNERS_SQL} = 0)::int`,
        'withoutOwners',
      )
      .getRawOne<SummaryRow>();

    const total = row?.total ?? 0;
    const confirmed = row?.confirmed ?? 0;
    return {
      total,
      coefficientTotal: Number(row?.coefficientTotal ?? 0),
      confirmed,
      pending: total - confirmed,
      withoutOwners: row?.withoutOwners ?? 0,
    };
  }

  async detail(tenantId: string, id: string): Promise<PropertyDetailView> {
    const row = await this.selectView(
      this.withCounts(tenantId).andWhere('property.id = :id', { id }),
    ).getRawOne<PropertyRow>();
    if (!row) throw new NotFoundException(PROPERTY_NOT_FOUND);

    const occupants = await this.occupants.find({
      where: { tenantId, propertyId: id },
      relations: OCCUPANT_VIEW_RELATIONS,
      order: { relation: 'ASC', createdAt: 'ASC' },
    });
    return {
      ...toPropertyView(row),
      occupants: occupants.map((occupant) => toOccupantView(occupant)),
    };
  }

  /** Inmueble del conjunto o 404 (nunca revela inmuebles de otro conjunto). */
  async findOrFail(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<Property> {
    const repository = manager?.getRepository(Property) ?? this.properties;
    const property = await repository.findOneBy({ tenantId, id });
    if (!property) throw new NotFoundException(PROPERTY_NOT_FOUND);
    return property;
  }

  private withCounts(tenantId: string): SelectQueryBuilder<Property> {
    return joinOccupantCounts(
      this.properties.createQueryBuilder('property'),
    ).where('property.tenant_id = :tenantId', { tenantId });
  }

  private selectView(
    builder: SelectQueryBuilder<Property>,
  ): SelectQueryBuilder<Property> {
    return builder
      .select('property.id', 'id')
      .addSelect('property.section', 'section')
      .addSelect('property.unit', 'unit')
      .addSelect('property.coefficient', 'coefficient')
      .addSelect(PARKINGS_SQL, 'parkings')
      .addSelect('property.monthly_fee', 'monthlyFee')
      .addSelect('property.occupancy', 'occupancy')
      .addSelect('property.managed_by_agency', 'managedByAgency')
      .addSelect('property.agency_name', 'agencyName')
      .addSelect(STATUS_SQL, 'status')
      .addSelect(OWNERS_SQL, 'owners')
      .addSelect(LESSEES_SQL, 'lessees')
      .addSelect(RESIDENTS_SQL, 'residents');
  }
}

function toPropertyView(row: PropertyRow): PropertyView {
  return {
    id: row.id,
    section: row.section,
    unit: row.unit,
    coefficient: toNumber(row.coefficient),
    parkings: row.parkings,
    monthlyFee: toNumber(row.monthlyFee),
    occupancy: row.occupancy,
    managedByAgency: row.managedByAgency,
    agencyName: row.agencyName,
    status: row.status,
    owners: Number(row.owners),
    lessees: Number(row.lessees),
    residents: Number(row.residents),
  };
}

const toNumber = (value: string | null): number | null =>
  value === null ? null : Number(value);
