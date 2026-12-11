import { Injectable } from '@nestjs/common';
import { formatLongDate } from '../../sanction-documents/template-formatters';
import { SanctionProcessStatus as S } from '../../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction as A } from '../../sanction-processes/sanction-process-transitions';
import { CaseActs } from '../acts/case-acts';
import { defenseReminderOn, isStageDue } from '../case-deadlines';
import { CaseRecipients } from '../case-recipients';
import type { CaseWork } from '../case-unit-of-work';
import { type CaseContext, updateCaseFile } from '../flow/case-context';
import { SanctionCaseLinks } from '../links/sanction-case-links';
import { SanctionCaseLifecycle } from '../sanction-case-lifecycle';
import { SanctionMessageKind } from '../sanction-message-kind';

/**
 * Lo que hace el sistema cuando vence un plazo del expediente (y el
 * recordatorio de descargos). Lo usan el barrido programado y las acciones que
 * dejan un expediente en un estado cuyo plazo ya venció (p. ej. la firmeza).
 */
@Injectable()
export class CaseTimerRunner {
  constructor(
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly acts: CaseActs,
    private readonly recipients: CaseRecipients,
    private readonly links: SanctionCaseLinks,
  ) {}

  /** Avanza el expediente mientras su etapa esté vencida. Devuelve si cambió. */
  async advance(
    work: CaseWork,
    context: CaseContext,
    today: string,
  ): Promise<boolean> {
    let changed = await this.remindDefense(work, context, today);
    while (isStageDue(context.process.status, context.caseFile, today)) {
      await this.expire(work, context);
      changed = true;
    }
    return changed;
  }

  private async expire(work: CaseWork, context: CaseContext): Promise<void> {
    const { process, caseFile } = context;
    const manager = work.manager;
    switch (process.status) {
      case S.AwaitingDefense:
        await this.lifecycle.transition(
          manager,
          process,
          A.DefenseTermEnded,
          null,
        );
        await this.acts.notifyStaff(
          work,
          context,
          await this.recipients.councilOf(manager, work.tenantId),
          SanctionMessageKind.DeadlineAlert,
          {
            subject: `Expediente ${process.code}: venció el plazo de descargos sin respuesta`,
            title: 'No se presentaron descargos',
            paragraphs: [
              'El propietario no presentó descargos dentro del término. Registre el número del acta y la fecha de la sesión del Consejo para expedir la resolución.',
            ],
            fields: [
              [
                'Plazo del Consejo',
                formatLongDate(caseFile.councilDefenseResponseDeadline!),
              ],
            ],
          },
        );
        return;
      case S.DefenseReview:
      case S.AwaitingResolution:
      case S.AppealReview:
        await this.lifecycle.transition(
          manager,
          process,
          A.CouncilTermExpired,
          null,
        );
        await this.acts.closeExpired(work, context);
        return;
      case S.AppealWindow:
        await this.lifecycle.transition(
          manager,
          process,
          A.AppealTermEnded,
          null,
        );
        return;
      case S.JudicialWindow:
        await this.lifecycle.transition(
          manager,
          process,
          A.JudicialTermEnded,
          null,
        );
        await this.acts.notifyStaff(
          work,
          context,
          await this.recipients.councilOf(manager, work.tenantId),
          SanctionMessageKind.DeadlineAlert,
          {
            subject: `Expediente ${process.code}: ¿se impugnó ante el juez?`,
            title: 'Verificación de impugnación judicial',
            paragraphs: [
              `Venció el plazo para impugnar la sanción ante el juez civil (${formatLongDate(caseFile.judicialDeadline!)}). Indique en el expediente si el propietario acudió al juez; mientras no responda, el cargue contable sigue bloqueado.`,
            ],
          },
        );
        return;
      case S.Firm:
        await this.lifecycle.transition(
          manager,
          process,
          A.ChargeDateReached,
          null,
        );
        await this.acts.orderCharge(work, context);
        return;
      default:
        throw new Error(`Estado sin vencimiento: ${process.status}`);
    }
  }

  /** Recordatorio al propietario antes de que venza el plazo de descargos (una vez). */
  private async remindDefense(
    work: CaseWork,
    context: CaseContext,
    today: string,
  ): Promise<boolean> {
    const { process, caseFile } = context;
    if (
      process.status !== S.AwaitingDefense ||
      !caseFile.defenseDeadline ||
      caseFile.defenseReminderSentAt ||
      today < defenseReminderOn(caseFile.defenseDeadline) ||
      today > caseFile.defenseDeadline
    ) {
      return false;
    }
    const deadline = formatLongDate(caseFile.defenseDeadline);
    await this.acts.notifyRespondents(
      work,
      context,
      SanctionMessageKind.DefenseReminder,
      {
        subject: `Recordatorio: presente sus descargos antes del ${deadline}`,
        title: 'Recordatorio de descargos',
        paragraphs: [
          `Le recordamos que el plazo para presentar sus descargos en el proceso sancionatorio vence el ${deadline}. Después de esa fecha el formulario se deshabilita.`,
        ],
        action: {
          label: 'PRESENTAR DESCARGOS',
          url: this.links.urlsFor(process.id).defenseFormUrl,
          until: deadline,
        },
      },
    );
    await updateCaseFile(work.manager, context, {
      defenseReminderSentAt: new Date(),
    });
    return true;
  }
}
