import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { findTenantProperty } from '../properties/find-tenant-property';
import { Tenant } from '../tenants/entities/tenant.entity';
import type { CreateSanctionProcessDto } from './dto/sanction-process.dto';
import {
  SanctionProcess,
  SanctionProcessStatus,
} from './entities/sanction-process.entity';
import {
  formatSanctionProcessCode,
  sanctionYear,
} from './sanction-process-code';
import { SanctionProcessNumbering } from './sanction-process-numbering';
import { SanctionProcessesQueryService } from './sanction-processes-query.service';
import type { SanctionProcessView } from './sanction-processes.views';

/**
 * Alta de procesos sancionatorios: consecutivo, código y auditoría en una
 * sola transacción. Los flujos de cada tipo (PSC, IPA) la usan para iniciar
 * su proceso.
 */
@Injectable()
export class SanctionProcessesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly numbering: SanctionProcessNumbering,
    private readonly queries: SanctionProcessesQueryService,
    private readonly audit: AuditService,
  ) {}

  async create(
    tenantId: string,
    dto: CreateSanctionProcessDto,
    actor: AuditActor,
  ): Promise<SanctionProcessView> {
    const created = await this.dataSource.transaction((manager) =>
      this.createWithin(manager, tenantId, dto, actor),
    );
    return this.queries.detail(tenantId, created.id);
  }

  /**
   * Alta dentro de la transacción de quien la pide (p. ej. la confirmación de
   * un listado IPA, que abre varios procesos a la vez). `status` permite al
   * flujo dejar el proceso en su estado inicial.
   */
  async createWithin(
    manager: EntityManager,
    tenantId: string,
    dto: CreateSanctionProcessDto,
    actor: AuditActor,
    status: SanctionProcessStatus = SanctionProcessStatus.Open,
  ): Promise<SanctionProcess> {
    const tenantCode = await findTenantCode(manager, tenantId);
    const property = await findTenantProperty(
      manager,
      tenantId,
      dto.propertyId,
    );
    const year = sanctionYear();
    const number = await this.numbering.next(manager, tenantId, dto.type, year);
    const code = formatSanctionProcessCode({
      tenantCode,
      type: dto.type,
      property,
      year,
      number,
    });

    const repository = manager.getRepository(SanctionProcess);
    const process = await repository.save(
      repository.create({
        tenantId,
        type: dto.type,
        year,
        number,
        code,
        status,
        propertyId: property.id,
        createdById: actor.actorUserId,
      }),
    );
    await this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId,
        action: AuditAction.SanctionProcessCreated,
        entityType: AuditEntityType.SanctionProcess,
        entityId: process.id,
        newValues: { code, type: dto.type, propertyId: property.id, status },
        meta: actor.meta,
      },
      manager,
    );
    return process;
  }
}

async function findTenantCode(
  manager: EntityManager,
  tenantId: string,
): Promise<string> {
  const tenant = await manager
    .getRepository(Tenant)
    .findOneByOrFail({ id: tenantId });
  if (!tenant.code) {
    throw new ConflictException(
      'El conjunto aún no tiene sigla registrada; solicítala a ZEWA para crear procesos.',
    );
  }
  return tenant.code;
}
