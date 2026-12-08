import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { Tenant } from '../tenants/entities/tenant.entity';
import type { UpdateSanctionScheduleDto } from './dto/sanction-settings.dto';
import { SanctionScheduleEntity } from './entities/sanction-schedule.entity';
import {
  DEFAULT_SANCTION_SCHEDULE,
  type SanctionSchedule,
  scheduleError,
} from './sanction-schedule';
import type { SanctionScheduleView } from './sanction-settings.views';

const SCHEDULE_KEYS = Object.keys(
  DEFAULT_SANCTION_SCHEDULE,
) as (keyof SanctionSchedule)[];

const valuesOf = (source: SanctionSchedule): SanctionSchedule =>
  Object.fromEntries(
    SCHEDULE_KEYS.map((key) => [key, source[key]]),
  ) as unknown as SanctionSchedule;

/**
 * Cronograma de los procesos sancionatorios de cada conjunto. Lo edita el
 * SUPERADMIN; los flujos lo leen al abrir un proceso y copian sus plazos al
 * expediente.
 */
@Injectable()
export class SanctionScheduleService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** Plazos vigentes del conjunto (los de por defecto si no los ha cambiado). */
  async scheduleOf(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<SanctionSchedule> {
    const saved = await manager
      .getRepository(SanctionScheduleEntity)
      .findOneBy({ tenantId });
    return valuesOf(saved ?? DEFAULT_SANCTION_SCHEDULE);
  }

  async view(tenantId: string): Promise<SanctionScheduleView> {
    const saved = await this.dataSource
      .getRepository(SanctionScheduleEntity)
      .findOneBy({ tenantId });
    return toScheduleView(saved);
  }

  /** Vista para el SUPERADMIN: 404 si el cliente no existe. */
  async viewForClient(tenantId: string): Promise<SanctionScheduleView> {
    await this.assertTenantExists(this.dataSource.manager, tenantId);
    return this.view(tenantId);
  }

  async update(
    tenantId: string,
    dto: UpdateSanctionScheduleDto,
    { actorUserId, meta }: AuditActor,
  ): Promise<SanctionScheduleView> {
    const schedule = valuesOf(dto);
    const error = scheduleError(schedule);
    if (error) throw new BadRequestException(error);

    const saved = await this.dataSource.transaction(async (manager) => {
      await this.assertTenantExists(manager, tenantId);
      const previous = await this.scheduleOf(tenantId, manager);
      const repository = manager.getRepository(SanctionScheduleEntity);
      const saved = await repository.save(
        repository.create({ tenantId, ...schedule, updatedById: actorUserId }),
      );
      if (SCHEDULE_KEYS.some((key) => previous[key] !== schedule[key])) {
        await this.audit.record(
          {
            actorUserId,
            tenantId,
            action: AuditAction.SanctionScheduleUpdated,
            entityType: AuditEntityType.SanctionSchedule,
            entityId: tenantId,
            previousValues: { ...previous },
            newValues: { ...schedule },
            meta,
          },
          manager,
        );
      }
      return saved;
    });
    return toScheduleView(saved);
  }

  private async assertTenantExists(
    manager: EntityManager,
    tenantId: string,
  ): Promise<void> {
    if (!(await manager.getRepository(Tenant).existsBy({ id: tenantId }))) {
      throw new NotFoundException('El cliente no existe.');
    }
  }
}

function toScheduleView(
  saved: SanctionScheduleEntity | null,
): SanctionScheduleView {
  return {
    ...valuesOf(saved ?? DEFAULT_SANCTION_SCHEDULE),
    isDefault: !saved,
    defaults: { ...DEFAULT_SANCTION_SCHEDULE },
    updatedAt: saved?.updatedAt ?? null,
  };
}
