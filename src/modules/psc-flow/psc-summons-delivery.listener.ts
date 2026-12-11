import { Injectable } from '@nestjs/common';
import { type AppEventPayload, OnAppEvent } from '../../shared/events';
import { CaseUnitOfWork } from '../sanction-cases/case-unit-of-work';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../sanction-cases/entities/sanction-document.entity';
import { SanctionMessageKind } from '../sanction-cases/sanction-message-kind';
import { findPscIncident } from './psc-incidents';
import { PscStaffNotices, StaffAudience } from './psc-staff-notices';

/**
 * Paso 5.5: si la citación PSC no llega a un responsable (o a su apoderado),
 * la administración recibe el aviso para corregir el correo en el censo o
 * registrar una notificación física.
 */
@Injectable()
export class PscSummonsDeliveryListener {
  constructor(
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly staffNotices: PscStaffNotices,
  ) {}

  @OnAppEvent('sanction-document.delivery-failed', { channel: 'internal' })
  async onDeliveryFailed({
    tenantId,
    processId,
    documentId,
    recipientName,
  }: AppEventPayload<'sanction-document.delivery-failed'>): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const document = await work.manager
        .getRepository(SanctionDocument)
        .findOneBy({ id: documentId, tenantId });
      if (document?.kind !== SanctionDocumentKind.Summons) return;
      const incident = await findPscIncident(work.manager, tenantId, processId);
      if (!incident) return;
      await this.staffNotices.send(work, incident, {
        audience: StaffAudience.Administration,
        message: SanctionMessageKind.SummonsDeliveryFailed,
        subject: 'No se pudo notificar la citación',
        paragraphs: [
          `No fue posible entregar la citación a ${recipientName}. Revise el correo registrado en el censo y reenvíe la notificación, o registre una notificación física con su soporte.`,
          'El plazo de descargos no empieza a correr hasta que la citación llegue a un responsable del proceso por correo o por notificación física.',
        ],
      });
    });
  }
}
