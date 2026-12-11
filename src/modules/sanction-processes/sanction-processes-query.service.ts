import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { containsPattern } from '../../utils/like';
import type { ListSanctionProcessesQueryDto } from './dto/sanction-process.dto';
import { SanctionProcess } from './entities/sanction-process.entity';
import type { SanctionProcessView } from './sanction-processes.views';

export const SANCTION_PROCESS_NOT_FOUND = 'El proceso sancionatorio no existe.';

/** Lecturas de procesos, siempre acotadas al conjunto de la sesión. */
@Injectable()
export class SanctionProcessesQueryService {
  constructor(
    @InjectRepository(SanctionProcess)
    private readonly processes: Repository<SanctionProcess>,
  ) {}

  async list(
    tenantId: string,
    query: ListSanctionProcessesQueryDto,
  ): Promise<PaginatedView<SanctionProcessView>> {
    const builder = this.processes
      .createQueryBuilder('process')
      .innerJoinAndSelect('process.property', 'property')
      .where('process.tenantId = :tenantId', { tenantId });
    if (query.search) {
      builder.andWhere('process.code ILIKE :search', {
        search: containsPattern(query.search),
      });
    }
    if (query.type) {
      builder.andWhere('process.type = :type', { type: query.type });
    }
    if (query.status) {
      builder.andWhere('process.status = :status', { status: query.status });
    }
    if (query.propertyId) {
      builder.andWhere('process.propertyId = :propertyId', {
        propertyId: query.propertyId,
      });
    }

    const [items, total] = await builder
      .orderBy('process.createdAt', 'DESC')
      .addOrderBy('process.id', 'ASC')
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();

    return {
      items: items.map(toSanctionProcessView),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async detail(tenantId: string, id: string): Promise<SanctionProcessView> {
    const process = await this.processes.findOne({
      where: { tenantId, id },
      relations: { property: true },
    });
    if (!process) throw new NotFoundException(SANCTION_PROCESS_NOT_FOUND);
    return toSanctionProcessView(process);
  }
}

/** Requiere la relación `property` cargada. */
export const toSanctionProcessView = (
  process: SanctionProcess,
): SanctionProcessView => ({
  id: process.id,
  code: process.code,
  type: process.type,
  year: process.year,
  number: process.number,
  status: process.status,
  property: {
    id: process.property!.id,
    section: process.property!.section,
    unit: process.property!.unit,
  },
  createdAt: process.createdAt,
});
