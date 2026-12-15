import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { MinimumWage } from './entities/minimum-wage.entity';

export interface MinimumWageView {
  year: number;
  amount: number;
  updatedAt: string;
}

const toView = ({ year, amount, updatedAt }: MinimumWage): MinimumWageView => ({
  year,
  amount,
  updatedAt: updatedAt.toISOString(),
});

/**
 * SMMLV por año del contexto global de ZEWA. Lo escribe solo el SUPERADMIN
 * (auditado con `tenant_id` nulo); el tasador lo lee con `amountOf`.
 */
@Injectable()
export class MinimumWagesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** `null` si el SUPERADMIN aún no registra el SMMLV de ese año. */
  async amountOf(
    year: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<number | null> {
    const saved = await manager.getRepository(MinimumWage).findOneBy({ year });
    return saved?.amount ?? null;
  }

  async list(): Promise<MinimumWageView[]> {
    const saved = await this.dataSource
      .getRepository(MinimumWage)
      .find({ order: { year: 'DESC' } });
    return saved.map(toView);
  }

  /** Registra o corrige el SMMLV del año; audita solo si cambia. */
  async set(
    year: number,
    amount: number,
    { actorUserId, meta }: AuditActor,
  ): Promise<MinimumWageView> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(MinimumWage);
      const previous = await this.amountOf(year, manager);
      if (previous === amount) {
        return toView(await repository.findOneByOrFail({ year }));
      }
      const saved = await repository.save(
        repository.create({ year, amount, updatedById: actorUserId }),
      );
      await this.audit.record(
        {
          actorUserId,
          tenantId: null,
          action: AuditAction.MinimumWageSet,
          entityType: AuditEntityType.MinimumWage,
          entityId: String(year),
          previousValues: previous === null ? null : { amount: previous },
          newValues: { year, amount },
          meta,
        },
        manager,
      );
      return toView(saved);
    });
  }

  /** Las multas ya fijadas conservan el valor que usaron: lo copia su desglose. */
  async remove(year: number, { actorUserId, meta }: AuditActor): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const previous = await this.amountOf(year, manager);
      if (previous === null) {
        throw new NotFoundException(
          `No hay salario mínimo registrado para ${year}.`,
        );
      }
      await manager.getRepository(MinimumWage).delete({ year });
      await this.audit.record(
        {
          actorUserId,
          tenantId: null,
          action: AuditAction.MinimumWageRemoved,
          entityType: AuditEntityType.MinimumWage,
          entityId: String(year),
          previousValues: { year, amount: previous },
          meta,
        },
        manager,
      );
    });
  }
}
