import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../../audit/audit-action';
import type { AuditActor } from '../../audit/audit-actor';
import { AuditService } from '../../audit/audit.service';
import type { ConciliationStageSource } from '../../fine-assessment/schedule/conciliation-stage';
import {
  coexistenceCatalog,
  FineScheduleQueryService,
} from '../../fine-assessment/schedule/fine-schedule-query.service';
import { conciliationRequiredRules } from '../../fine-assessment/rules/fine-rule-set';
import { CaseRecipients } from '../../sanction-cases/case-recipients';
import { ConciliationStageSetting } from './entities/conciliation-stage-setting.entity';

export const STAGE_WITHOUT_COMMITTEE =
  'Para habilitar la conciliación previa, el conjunto necesita al menos una persona con el rol Comité de Convivencia vigente. Asígnalo en «Roles y responsabilidades».';

export const stageRequiredByConducts = (names: readonly string[]): string =>
  `No se puede deshabilitar la conciliación previa: la tabla de tasación vigente la exige para ${names.map((name) => `«${name}»`).join(', ')}. Cambia primero esa exigencia en la tabla de tasación.`;

export interface ConciliationStageView {
  enabled: boolean;
  /** Miembros vigentes del comité de convivencia. */
  committee: { name: string }[];
  /** Conductas de la tabla vigente que exigen la conciliación. */
  requiringConducts: { key: string; name: string }[];
  updatedAt: Date | null;
}

/**
 * Habilitación de la etapa de conciliación previa del conjunto (FLUJO PSC,
 * apartado 3) y fuente del puerto `ConciliationStage` del tasador. Coherencia
 * en ambos sentidos (CA-12): se habilita solo con comité vigente y no se
 * deshabilita mientras la tabla vigente tenga conductas que la exigen.
 */
@Injectable()
export class PscConciliationStageSettings implements ConciliationStageSource {
  constructor(
    private readonly dataSource: DataSource,
    private readonly schedules: FineScheduleQueryService,
    private readonly recipients: CaseRecipients,
    private readonly audit: AuditService,
  ) {}

  async isEnabled(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<boolean> {
    const setting = await manager
      .getRepository(ConciliationStageSetting)
      .findOneBy({ tenantId });
    return setting?.enabled ?? false;
  }

  async view(tenantId: string): Promise<ConciliationStageView> {
    const { manager } = this.dataSource;
    const setting = await manager
      .getRepository(ConciliationStageSetting)
      .findOneBy({ tenantId });
    const committee = await this.recipients.committeeOf(manager, tenantId);
    const requiring = await this.requiringConducts(manager, tenantId);
    return {
      enabled: setting?.enabled ?? false,
      committee: committee.map(({ name }) => ({ name })),
      requiringConducts: requiring,
      updatedAt: setting?.updatedAt ?? null,
    };
  }

  async update(
    tenantId: string,
    enabled: boolean,
    { actorUserId, meta }: AuditActor,
  ): Promise<ConciliationStageView> {
    await this.dataSource.transaction(async (manager) => {
      const previous = await this.isEnabled(tenantId, manager);
      if (previous === enabled) return;
      if (enabled) {
        const committee = await this.recipients.committeeOf(manager, tenantId);
        if (!committee.length) {
          throw new ConflictException(STAGE_WITHOUT_COMMITTEE);
        }
      } else {
        const requiring = await this.requiringConducts(manager, tenantId);
        if (requiring.length) {
          throw new ConflictException(
            stageRequiredByConducts(requiring.map(({ name }) => name)),
          );
        }
      }
      const repository = manager.getRepository(ConciliationStageSetting);
      await repository.save(
        repository.create({ tenantId, enabled, updatedById: actorUserId }),
      );
      await this.audit.record(
        {
          actorUserId,
          tenantId,
          action: AuditAction.ConciliationStageUpdated,
          entityType: AuditEntityType.ConciliationStage,
          entityId: tenantId,
          previousValues: { enabled: previous },
          newValues: { enabled },
          meta,
        },
        manager,
      );
    });
    return this.view(tenantId);
  }

  private async requiringConducts(
    manager: EntityManager,
    tenantId: string,
  ): Promise<{ key: string; name: string }[]> {
    const schedule = await this.schedules.current(tenantId, null, manager);
    if (!schedule) return [];
    return conciliationRequiredRules(coexistenceCatalog(schedule)).map(
      ({ key, conduct }) => ({ key, name: conduct?.name ?? key }),
    );
  }
}
