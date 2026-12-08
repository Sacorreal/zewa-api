import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { UpdateIpaFineSettingDto } from './dto/sanction-settings.dto';
import { IpaFineSetting } from './entities/ipa-fine-setting.entity';
import {
  ipaFineSettingError,
  type IpaFineSettingValues,
} from './ipa-fine-setting';
import type { IpaFineSettingView } from './sanction-settings.views';

const valuesOf = ({
  unit,
  value,
  basis,
}: IpaFineSettingValues): IpaFineSettingValues => ({ unit, value, basis });

/**
 * Constante del valor de la sanción IPA que configura el administrador. El
 * flujo IPA la usa como regla de respaldo cuando no hay tabla de tasación.
 */
@Injectable()
export class IpaFineSettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** `null` si el conjunto aún no la configura. */
  async valuesOf(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<IpaFineSettingValues | null> {
    const saved = await manager
      .getRepository(IpaFineSetting)
      .findOneBy({ tenantId });
    return saved && valuesOf(saved);
  }

  async view(tenantId: string): Promise<IpaFineSettingView> {
    const saved = await this.dataSource
      .getRepository(IpaFineSetting)
      .findOneBy({ tenantId });
    return {
      setting: saved && valuesOf(saved),
      updatedAt: saved?.updatedAt ?? null,
    };
  }

  async update(
    tenantId: string,
    dto: UpdateIpaFineSettingDto,
    { actorUserId, meta }: AuditActor,
  ): Promise<IpaFineSettingView> {
    const values = valuesOf({ ...dto, basis: dto.basis.trim() });
    const error = ipaFineSettingError(values);
    if (error) throw new BadRequestException(error);

    const saved = await this.dataSource.transaction(async (manager) => {
      const previous = await this.valuesOf(tenantId, manager);
      const repository = manager.getRepository(IpaFineSetting);
      const saved = await repository.save(
        repository.create({ tenantId, ...values, updatedById: actorUserId }),
      );
      const changed =
        !previous ||
        previous.unit !== values.unit ||
        previous.value !== values.value ||
        previous.basis !== values.basis;
      if (changed) {
        await this.audit.record(
          {
            actorUserId,
            tenantId,
            action: AuditAction.IpaFineSettingUpdated,
            entityType: AuditEntityType.IpaFineSetting,
            entityId: tenantId,
            previousValues: previous && { ...previous },
            newValues: { ...values },
            meta,
          },
          manager,
        );
      }
      return saved;
    });
    return { setting: valuesOf(saved), updatedAt: saved.updatedAt };
  }
}
