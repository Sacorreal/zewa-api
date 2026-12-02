import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { StorageService } from '../../shared/storage';
import { todayInColombia } from '../../utils/colombia-date';
import type { ListProxyAuthorizationsQueryDto } from './dto/proxy-authorization.dto';
import {
  ProxyAuthorization,
  ProxyAuthorizationStatus,
} from './entities/proxy-authorization.entity';
import {
  type ProxyAuthorizationView,
  toProxyAuthorizationView,
} from './proxy-authorizations.views';

const NOT_FOUND = 'La autorización de apoderado no existe en este conjunto.';

type StatusFilter = NonNullable<ListProxyAuthorizationsQueryDto['status']>;

const STATUS_SQL: Record<StatusFilter, string> = {
  ACTIVE: `proxy.status = 'ACTIVE' AND proxy.valid_from <= :today AND proxy.valid_until >= :today`,
  SCHEDULED: `proxy.status = 'ACTIVE' AND proxy.valid_from > :today`,
  EXPIRED: `proxy.status = 'ACTIVE' AND proxy.valid_until < :today`,
  REVOKED: `proxy.status = 'REVOKED'`,
};

/** Lecturas de las autorizaciones de apoderado del conjunto de la sesión. */
@Injectable()
export class ProxyAuthorizationsQueryService {
  constructor(
    @InjectRepository(ProxyAuthorization)
    private readonly authorizations: Repository<ProxyAuthorization>,
    private readonly storage: StorageService,
  ) {}

  async list(
    tenantId: string,
    query: ListProxyAuthorizationsQueryDto,
  ): Promise<PaginatedView<ProxyAuthorizationView>> {
    const builder = this.withRelations().where('proxy.tenant_id = :tenantId', {
      tenantId,
    });
    if (query.propertyId) {
      builder.andWhere('proxy.property_id = :propertyId', {
        propertyId: query.propertyId,
      });
    }
    if (query.attorneyMembershipId) {
      builder.andWhere('proxy.attorney_membership_id = :attorneyId', {
        attorneyId: query.attorneyMembershipId,
      });
    }
    if (query.status) {
      builder.andWhere(STATUS_SQL[query.status], { today: todayInColombia() });
    }
    const [items, total] = await builder
      .orderBy('proxy.created_at', 'DESC')
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();
    return {
      items: await this.toViews(tenantId, items),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Autorizaciones donde la persona actúa como apoderada (ficha de la persona). */
  async forAttorney(
    tenantId: string,
    membershipId: string,
  ): Promise<ProxyAuthorizationView[]> {
    const items = await this.withRelations()
      .where('proxy.tenant_id = :tenantId', { tenantId })
      .andWhere('proxy.attorney_membership_id = :membershipId', {
        membershipId,
      })
      .orderBy('proxy.created_at', 'DESC')
      .getMany();
    return this.toViews(tenantId, items);
  }

  async view(tenantId: string, id: string): Promise<ProxyAuthorizationView> {
    const authorization = await this.withRelations()
      .where('proxy.tenant_id = :tenantId', { tenantId })
      .andWhere('proxy.id = :id', { id })
      .getOne();
    if (!authorization) throw new NotFoundException(NOT_FOUND);
    const [view] = await this.toViews(tenantId, [authorization]);
    return view;
  }

  /** Con bloqueo, para revocarla dentro de una transacción. */
  async findOrFail(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<ProxyAuthorization> {
    const authorization = await manager
      .getRepository(ProxyAuthorization)
      .findOne({
        where: { tenantId, id },
        lock: { mode: 'pessimistic_write' },
      });
    if (!authorization) throw new NotFoundException(NOT_FOUND);
    return authorization;
  }

  /** Autorizaciones activas y no vencidas de la persona (sostienen el rol APODERADO). */
  findCurrentForAttorney(
    tenantId: string,
    membershipId: string,
    manager: EntityManager,
  ): Promise<ProxyAuthorization[]> {
    return manager
      .getRepository(ProxyAuthorization)
      .createQueryBuilder('proxy')
      .where('proxy.tenant_id = :tenantId', { tenantId })
      .andWhere('proxy.attorney_membership_id = :membershipId', {
        membershipId,
      })
      .andWhere('proxy.status = :status', {
        status: ProxyAuthorizationStatus.Active,
      })
      .andWhere('proxy.valid_until >= :today', { today: todayInColombia() })
      .getMany();
  }

  private withRelations(): SelectQueryBuilder<ProxyAuthorization> {
    return this.authorizations
      .createQueryBuilder('proxy')
      .innerJoinAndSelect('proxy.property', 'property')
      .innerJoinAndSelect('proxy.attorney', 'attorney')
      .innerJoinAndSelect('attorney.user', 'attorneyUser')
      .leftJoinAndSelect('proxy.owner', 'owner')
      .leftJoinAndSelect('owner.user', 'ownerUser');
  }

  private toViews(
    tenantId: string,
    items: readonly ProxyAuthorization[],
  ): Promise<ProxyAuthorizationView[]> {
    return Promise.all(
      items.map(async (authorization) =>
        toProxyAuthorizationView(
          authorization,
          await this.storage.getAccessUrl(
            tenantId,
            authorization.documentKey,
            'private',
          ),
        ),
      ),
    );
  }
}
