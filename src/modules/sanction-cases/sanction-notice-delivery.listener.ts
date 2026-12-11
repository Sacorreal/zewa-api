import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  type AppEventPayload,
  EventBusService,
  OnAppEvent,
} from '../../shared/events';
import { colombiaDateOf } from '../../utils/colombia-date';
import { SanctionDocument } from './entities/sanction-document.entity';
import {
  PRINCIPAL_RECIPIENTS,
  SanctionDeliveryStatus,
  SanctionNotification,
} from './entities/sanction-notification.entity';
import { wasAlreadyNotified } from './sanction-case-notices';

/**
 * Registra el resultado de cada correo del expediente. La primera entrega a un
 * destinatario principal fija la fecha de notificación del acto y se anuncia
 * con `sanction-document.notified` para que el flujo avance; un fallo con un
 * destinatario principal se anuncia con `sanction-document.delivery-failed`.
 */
@Injectable()
export class SanctionNoticeDeliveryListener {
  constructor(
    private readonly dataSource: DataSource,
    private readonly eventBus: EventBusService,
  ) {}

  @OnAppEvent('sanction-notice.delivery-succeeded', { channel: 'internal' })
  async markSent({
    notificationId,
    occurredAt,
  }: AppEventPayload<'sanction-notice.delivery-succeeded'>): Promise<void> {
    const notified = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(SanctionNotification);
      const notification = await repository.findOneBy({ id: notificationId });
      if (!notification) return null;
      await repository.update(
        { id: notificationId },
        {
          status: SanctionDeliveryStatus.Sent,
          deliveredAt: occurredAt,
          failureReason: null,
        },
      );
      if (
        !notification.documentId ||
        !PRINCIPAL_RECIPIENTS.includes(notification.recipientRole)
      ) {
        return null;
      }
      const document = await manager
        .getRepository(SanctionDocument)
        .findOneByOrFail({ id: notification.documentId });
      if (await wasAlreadyNotified(manager, document, notificationId)) {
        return null;
      }
      return {
        tenantId: document.tenantId,
        processId: document.sanctionProcessId,
        documentId: document.id,
        notifiedOn: colombiaDateOf(occurredAt),
      };
    });
    if (notified) {
      await this.eventBus.emitAndWait('sanction-document.notified', notified);
    }
  }

  @OnAppEvent('sanction-notice.delivery-failed', { channel: 'internal' })
  async markFailed({
    notificationId,
    reason,
  }: AppEventPayload<'sanction-notice.delivery-failed'>): Promise<void> {
    const repository = this.dataSource.getRepository(SanctionNotification);
    await repository.update(
      { id: notificationId },
      { status: SanctionDeliveryStatus.Failed, failureReason: reason },
    );
    const notification = await repository.findOneBy({ id: notificationId });
    if (
      !notification?.documentId ||
      !PRINCIPAL_RECIPIENTS.includes(notification.recipientRole)
    ) {
      return;
    }
    await this.eventBus.emitAndWait('sanction-document.delivery-failed', {
      tenantId: notification.tenantId,
      processId: notification.sanctionProcessId,
      documentId: notification.documentId,
      recipientName: notification.recipientName,
    });
  }
}
