import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EventBusService } from '../../shared/events';
import { normalizeEmail } from '../../utils/email';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { Tenant } from '../tenants/entities/tenant.entity';
import { CouncilNotificationRecipient } from './council-notification-recipient';
import type { CouncilSettingsView } from './council.views';
import type { UpdateCouncilSettingsDto } from './dto/council-settings.dto';
import { CouncilSettings } from './entities/council-settings.entity';

/**
 * Configuración del consejo que gestiona el administrador. El cambio se
 * audita en la misma transacción y, si hay un correo nuevo, se le confirma
 * el registro por el bus después del commit.
 */
@Injectable()
export class CouncilSettingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly recipient: CouncilNotificationRecipient,
    private readonly audit: AuditService,
    private readonly eventBus: EventBusService,
  ) {}

  async get(tenantId: string): Promise<CouncilSettingsView> {
    const settings = await this.dataSource
      .getRepository(CouncilSettings)
      .findOneBy({ tenantId });
    return toCouncilSettingsView(settings);
  }

  async update(
    tenantId: string,
    { notificationEmail }: UpdateCouncilSettingsDto,
    { actorUserId, meta }: AuditActor,
  ): Promise<CouncilSettingsView> {
    const email = notificationEmail ? normalizeEmail(notificationEmail) : null;
    const { saved, previous, tenantName } = await this.dataSource.transaction(
      async (manager) => {
        const previous = await this.recipient.emailOf(tenantId, manager);
        const repository = manager.getRepository(CouncilSettings);
        const saved = await repository.save(
          repository.create({
            tenantId,
            notificationEmail: email,
            updatedById: actorUserId,
          }),
        );
        if (previous !== email) {
          await this.audit.record(
            {
              actorUserId,
              tenantId,
              action: AuditAction.CouncilSettingsUpdated,
              entityType: AuditEntityType.CouncilSettings,
              entityId: tenantId,
              previousValues: { notificationEmail: previous },
              newValues: { notificationEmail: email },
              meta,
            },
            manager,
          );
        }
        const { name } = await manager
          .getRepository(Tenant)
          .findOneByOrFail({ id: tenantId });
        return { saved, previous, tenantName: name };
      },
    );

    if (email && email !== previous) {
      this.eventBus.emit('council.notification-email-registered', {
        tenantId,
        tenantName,
        email,
        registeredAt: saved.updatedAt,
      });
    }
    return toCouncilSettingsView(saved);
  }
}

function toCouncilSettingsView(
  settings: CouncilSettings | null,
): CouncilSettingsView {
  return {
    notificationEmail: settings?.notificationEmail ?? null,
    updatedAt: settings?.updatedAt ?? null,
  };
}
