import { Injectable } from '@nestjs/common';
import { type AppEventPayload, OnAppEvent } from '../../shared/events';
import { SanctionProcessStatus } from '../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction } from '../sanction-processes/sanction-process-transitions';
import { SANCTION_RESOLUTIONS } from './acts/case-acts';
import {
  defenseDeadlines,
  judicialDeadlines,
  resolutionDeadlines,
} from './case-deadlines';
import { CaseUnitOfWork } from './case-unit-of-work';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from './entities/sanction-document.entity';
import { loadCase, updateCaseFile } from './flow/case-context';
import { SanctionCaseLifecycle } from './sanction-case-lifecycle';

/** Actos cuya notificación abre un plazo del expediente. */
const TERM_OPENING_DOCUMENTS: readonly SanctionDocumentKind[] = [
  SanctionDocumentKind.Summons,
  ...SANCTION_RESOLUTIONS,
  SanctionDocumentKind.AppealDismissed,
];

/**
 * Un acto quedó notificado: la citación abre el plazo de descargos, la
 * resolución de sanción el de reposición e impugnación, y el rechazo de la
 * reposición el mes para acudir al juez. Idempotente: si el expediente ya
 * avanzó (o el plazo ya tiene fecha), no hace nada.
 */
@Injectable()
export class CaseNotifiedListener {
  constructor(
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
  ) {}

  @OnAppEvent('sanction-document.notified', { channel: 'internal' })
  async onNotified({
    tenantId,
    processId,
    documentId,
    notifiedOn,
  }: AppEventPayload<'sanction-document.notified'>): Promise<void> {
    await this.unitOfWork.run(tenantId, async (work) => {
      const document = await work.manager
        .getRepository(SanctionDocument)
        .findOneByOrFail({ id: documentId, tenantId });
      // Los demás actos (p. ej. la invitación a conciliar, previa al
      // expediente) no abren plazos: no hay nada que avanzar.
      if (!TERM_OPENING_DOCUMENTS.includes(document.kind)) return;
      const context = await loadCase(work.manager, tenantId, processId, true);
      const { process, caseFile } = context;

      if (
        document.kind === SanctionDocumentKind.Summons &&
        process.status === SanctionProcessStatus.PendingNotification
      ) {
        await updateCaseFile(
          work.manager,
          context,
          defenseDeadlines(notifiedOn, caseFile.terms),
        );
        await this.lifecycle.transition(
          work.manager,
          process,
          SanctionProcessAction.SummonsNotified,
          null,
        );
      }

      if (
        SANCTION_RESOLUTIONS.includes(document.kind) &&
        process.status === SanctionProcessStatus.ResolutionNotification
      ) {
        await updateCaseFile(
          work.manager,
          context,
          resolutionDeadlines(notifiedOn, caseFile.terms),
        );
        await this.lifecycle.transition(
          work.manager,
          process,
          SanctionProcessAction.ResolutionNotified,
          null,
        );
      }

      if (
        document.kind === SanctionDocumentKind.AppealDismissed &&
        process.status === SanctionProcessStatus.JudicialWindow &&
        !caseFile.judicialDeadline
      ) {
        await updateCaseFile(
          work.manager,
          context,
          judicialDeadlines(notifiedOn),
        );
      }
    });
  }
}
