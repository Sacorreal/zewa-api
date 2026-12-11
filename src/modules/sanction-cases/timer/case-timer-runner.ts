import { Injectable } from '@nestjs/common';
import { formatLongDate } from '../../sanction-documents/template-formatters';
import { SanctionProcessStatus as S } from '../../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessAction as A } from '../../sanction-processes/sanction-process-transitions';
import { CaseActs } from '../acts/case-acts';
import { defenseReminderOn, isStageDue } from '../case-deadlines';
import { CaseRecipients } from '../case-recipients';
import type { CaseWork } from '../case-unit-of-work';
import { type CaseContext, updateCaseFile } from '../flow/case-context';
import { SanctionCaseLifecycle } from '../sanction-case-lifecycle';
import { SanctionMessageKind } from '../sanction-message-kind';
import { enforcementOf, SanctionEnforcement } from '../sanction-enforcement';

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
  ) {}

  /** Avanza el expediente mientras su etapa esté vencida. Devuelve si cambió. */
  async advance(
    work: CaseWork,
    context: CaseContext,
    today: string,
  ): Promise<boolean> {
    let changed = await this.remindDefense(work, context, today);
    while (
      isStageDue(
        context.process.status,
        context.caseFile,
        enforcementOf(context.assessment),
        today,
      )
    ) {
      await this.expire(work, context);
      changed = true;
    }
    return changed;
  }

  /**
   * El expediente acaba de quedar en firme (sin impugnación o con fallo que la
   * confirma). La medida con duración espera que la administración registre
   * sus fechas: se le avisa. Luego corre lo vencido (orden de cargue o cierre
   * de la medida inmediata).
   */
  async settleFirmness(
    work: CaseWork,
    context: CaseContext,
    today: string,
  ): Promise<void> {
    if (
      enforcementOf(context.assessment) ===
      SanctionEnforcement.MeasureWithDuration
    ) {
      await this.acts.notifyStaff(
        work,
        context,
        await this.recipients.administratorsOf(work.manager, work.tenantId),
        SanctionMessageKind.MeasurePending,
        {
          subject: `Registrar la aplicación de la medida – Expediente ${context.process.code} – ${context.caseFile.unitLocation}`,
          title: 'Registrar la aplicación de la medida',
          paragraphs: [
            `La sanción quedó en firme. Registre las fechas de inicio y de fin de la medida ${context.assessment!.measure!.description} para comunicarlas al sancionado.`,
          ],
        },
      );
    }
    await this.advance(work, context, today);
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
        if (
          enforcementOf(context.assessment) ===
          SanctionEnforcement.AccountingCharge
        ) {
          await this.lifecycle.transition(
            manager,
            process,
            A.ChargeDateReached,
            null,
          );
          await this.acts.orderCharge(work, context);
          return;
        }
        await this.fulfillMeasure(work, context);
        return;
      case S.MeasureInProgress:
        await this.fulfillMeasure(work, context);
        return;
      default:
        throw new Error(`Estado sin vencimiento: ${process.status}`);
    }
  }

  /** Cierre por cumplimiento de la medida (inmediata en firme, o al terminar su duración). */
  private async fulfillMeasure(
    work: CaseWork,
    context: CaseContext,
  ): Promise<void> {
    await this.lifecycle.transition(
      work.manager,
      context.process,
      A.MeasureFulfilled,
      null,
    );
    await this.acts.closeMeasureFulfilled(work, context);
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
    await this.acts.remindDefense(work, context);
    await updateCaseFile(work.manager, context, {
      defenseReminderSentAt: new Date(),
    });
    return true;
  }
}
