import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type AppEventPayload, EventBusService } from '../../shared/events';
import type { EmailContent } from '../../shared/notifications/email/templates/email-layout';
import type { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import type { CaseWork } from './case-unit-of-work';
import type { SanctionDocument } from './entities/sanction-document.entity';
import {
  PRINCIPAL_RECIPIENTS,
  SanctionDeliveryStatus,
  SanctionNotification,
  type SanctionRecipientRole,
} from './entities/sanction-notification.entity';
import { SanctionPhysicalNotice } from './entities/sanction-physical-notice.entity';
import type { SanctionMessageKind } from './sanction-message-kind';

/** Archivo del storage que se adjunta (documento expedido o prueba). */
export interface AttachedFile {
  storageKey: string;
  fileName: string;
}

export interface CaseRecipient {
  role: SanctionRecipientRole;
  name: string;
  email: string;
}

export interface SendNoticeInput {
  process: SanctionProcess;
  message: SanctionMessageKind;
  recipients: readonly CaseRecipient[];
  /** Contenido del correo para cada destinatario (un correo por persona). */
  content: (recipient: CaseRecipient) => EmailContent;
  /** Acto notificado (se adjunta su PDF). */
  document?: SanctionDocument | null;
  /** PDF adicionales (p. ej. el auto de cierre junto a la decisión). */
  extraAttachments?: readonly AttachedFile[];
}

/**
 * Envío de correos del expediente: un registro por destinatario y acto (con
 * su estado de entrega) y el correo tras el commit, a nombre del conjunto.
 */
@Injectable()
export class SanctionCaseNotices {
  constructor(private readonly eventBus: EventBusService) {}

  async send(work: CaseWork, input: SendNoticeInput): Promise<void> {
    const { process, document = null, extraAttachments = [] } = input;
    const recipients = uniqueByEmail(input.recipients);
    if (!recipients.length) return;

    const repository = work.manager.getRepository(SanctionNotification);
    const rows = await repository.save(
      recipients.map((recipient) =>
        repository.create({
          tenantId: process.tenantId,
          sanctionProcessId: process.id,
          documentId: document?.id ?? null,
          message: input.message,
          recipientRole: recipient.role,
          recipientName: recipient.name,
          recipientEmail: recipient.email,
        }),
      ),
    );
    const attachments = [document, ...extraAttachments]
      .filter((file): file is AttachedFile => Boolean(file))
      .map(({ storageKey, fileName }) => ({ storageKey, fileName }));

    rows.forEach((row, index) => {
      const recipient = recipients[index];
      const payload: AppEventPayload<'sanction-notice.requested'> = {
        notificationId: row.id,
        tenantId: process.tenantId,
        to: { name: recipient.name, email: recipient.email },
        content: input.content(recipient),
        attachments,
        idempotencyKey: `sanction-notice/${row.id}`,
      };
      work.afterCommit(() =>
        this.eventBus.emit('sanction-notice.requested', payload),
      );
    });
  }
}

/** Un correo por dirección: el mismo destinatario no se repite en un envío. */
function uniqueByEmail(recipients: readonly CaseRecipient[]): CaseRecipient[] {
  const seen = new Set<string>();
  return recipients.filter(({ email }) => {
    const key = email.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * ¿El acto ya estaba notificado? Lo está si alguna entrega a un destinatario
 * principal salió bien o si se registró una notificación física. Bloquea la
 * fila del documento para que dos entregas simultáneas no cuenten dos veces.
 */
export async function wasAlreadyNotified(
  manager: EntityManager,
  document: Pick<SanctionDocument, 'id' | 'tenantId'>,
  exceptNotificationId: string | null,
): Promise<boolean> {
  await manager.query(
    `SELECT 1 FROM "sanction_documents" WHERE "id" = $1 AND "tenant_id" = $2 FOR UPDATE`,
    [document.id, document.tenantId],
  );
  const delivered = await manager
    .getRepository(SanctionNotification)
    .createQueryBuilder('notification')
    .where('notification.documentId = :documentId', {
      documentId: document.id,
    })
    .andWhere('notification.status = :sent', {
      sent: SanctionDeliveryStatus.Sent,
    })
    .andWhere('notification.recipientRole IN (:...roles)', {
      roles: PRINCIPAL_RECIPIENTS,
    })
    .andWhere(exceptNotificationId ? 'notification.id <> :except' : 'TRUE', {
      except: exceptNotificationId,
    })
    .getExists();
  if (delivered) return true;
  return manager
    .getRepository(SanctionPhysicalNotice)
    .existsBy({ documentId: document.id, tenantId: document.tenantId });
}
