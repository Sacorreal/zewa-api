import { ConflictException, Injectable } from '@nestjs/common';
import { todayInColombia } from '../../../utils/colombia-date';
import type { EmailContent } from '../../../shared/notifications/email/templates/email-layout';
import {
  type CaseEmailAction,
  type CaseEmailContext,
  type NoticeEmailInput,
  SUMMONS_STAGE_NOTE,
  internalNoticeEmail,
  ownerNoticeEmail,
  sanctionRemittanceEmail,
} from '../../sanction-documents/case-emails';
import { sanctionClassValues } from '../../sanction-documents/sanction-class-values';
import { formatLongDate } from '../../sanction-documents/template-formatters';
import type { TemplateValues } from '../../sanction-documents/template-variables';
import type { CaseWork } from '../case-unit-of-work';
import { defenseDeadlines, resolutionDeadlines } from '../case-deadlines';
import {
  SanctionDocumentKind,
  type SanctionDocument,
} from '../entities/sanction-document.entity';
import type { CaseContext } from '../flow/case-context';
import { updateCaseFile } from '../flow/case-context';
import {
  caseTemplateValues,
  sanctionOutcomeOf,
} from '../flow/case-template-values';
import { type CaseAudience, partiesOf } from '../case-audience';
import { SanctionFlowRegistry } from '../flow/sanction-flow-policy';
import { CaseRecipients } from '../case-recipients';
import { SanctionCaseLinks } from '../links/sanction-case-links';
import { SanctionCaseDocuments } from '../sanction-case-documents';
import {
  type AttachedFile,
  type CaseRecipient,
  SanctionCaseNotices,
} from '../sanction-case-notices';
import { SanctionMessageKind } from '../sanction-message-kind';
import { SanctionResolutionNumbering } from '../sanction-resolution-numbering';
import { sanctionYear } from '../../sanction-processes/sanction-process-code';

export interface NotifyDocumentOptions {
  /** Otros archivos que acompañan el acto (pruebas, auto de cierre...). */
  attachments?: readonly AttachedFile[];
  action?: CaseEmailAction;
  stageNote?: string;
  /** Variables propias del acto (p. ej. el plazo previsto) para su correo. */
  values?: TemplateValues;
}

/** Variables manuales de una decisión del Consejo. */
export interface CouncilActValues {
  councilConcept?: string | null;
  councilMinutesNumber: string;
  councilSessionDate: string;
}

/** Resoluciones que imponen la sanción (abren el plazo de reposición). */
export const SANCTION_RESOLUTIONS: readonly SanctionDocumentKind[] = [
  SanctionDocumentKind.SanctionResolutionWithDefense,
  SanctionDocumentKind.SanctionResolutionWithoutDefense,
];

/**
 * Actos compuestos del expediente: expedir el documento con la plantilla del
 * tipo de proceso y notificarlo a quien corresponde (un correo por persona).
 */
@Injectable()
export class CaseActs {
  constructor(
    private readonly flows: SanctionFlowRegistry,
    private readonly documents: SanctionCaseDocuments,
    private readonly notices: SanctionCaseNotices,
    private readonly recipients: CaseRecipients,
    private readonly links: SanctionCaseLinks,
    private readonly resolutions: SanctionResolutionNumbering,
  ) {}

  /** Expide un acto con las variables del expediente más las indicadas. */
  async issue(
    work: CaseWork,
    context: CaseContext,
    kind: SanctionDocumentKind,
    values: TemplateValues = {},
  ): Promise<SanctionDocument> {
    return this.documents.issue(work, {
      process: context.process,
      template: this.flows.templateOf(context.process.type, kind),
      values: { ...(await this.valuesOf(work, context)), ...values },
    });
  }

  /** Variables del expediente más las propias del flujo (en PSC, el hecho y la conducta). */
  async valuesOf(
    work: CaseWork,
    context: CaseContext,
  ): Promise<TemplateValues> {
    const { caseValues } = this.flows.policyOf(context.process.type);
    return {
      ...caseTemplateValues(context, this.links.urlsFor(context.process.id)),
      ...(caseValues ? await caseValues(work.manager, context) : {}),
    };
  }

  emailContextOf(context: CaseContext): CaseEmailContext {
    return {
      tenantName: context.tenant.name,
      processCode: context.process.code,
      unitLocation: context.caseFile.unitLocation,
      reason: context.caseFile.reason,
      caseStatusUrl: this.links.urlsFor(context.process.id).caseStatusUrl,
    };
  }

  /** Responsables, apoderados y copias informativas del expediente. */
  audienceOf(work: CaseWork, context: CaseContext): Promise<CaseAudience> {
    return this.recipients.audienceOf(
      work.manager,
      work.tenantId,
      context.process.propertyId,
      partiesOf(context.caseFile),
    );
  }

  /**
   * Notifica un acto a los responsables (y apoderados) con el PDF adjunto y el
   * cuerpo de correo del flujo; los propietarios no responsables reciben la
   * copia informativa.
   */
  async notifyDocument(
    work: CaseWork,
    context: CaseContext,
    document: SanctionDocument,
    message: SanctionMessageKind,
    {
      attachments = [],
      action,
      stageNote,
      values: actValues = {},
    }: NotifyDocumentOptions = {},
  ): Promise<void> {
    const emailContext = this.emailContextOf(context);
    const { emails } = this.flows.policyOf(context.process.type);
    const values = { ...(await this.valuesOf(work, context)), ...actValues };
    await this.sendAct(work, context, {
      message,
      document,
      attachments,
      values,
      principalContent: (recipient) =>
        emails.formalNotice(emailContext, {
          recipientName: recipient.name,
          document,
          values,
          action,
          stageNote,
        }),
    });
  }

  /**
   * Envía un acto a los destinatarios principales con su cuerpo y, si el flujo
   * y el acto la prevén, la copia informativa con los mismos adjuntos (sin
   * enlaces a los formularios).
   */
  private async sendAct(
    work: CaseWork,
    context: CaseContext,
    act: {
      message: SanctionMessageKind;
      document: SanctionDocument;
      attachments: readonly AttachedFile[];
      values: TemplateValues;
      principalContent: (recipient: CaseRecipient) => EmailContent;
    },
  ): Promise<void> {
    await this.sendToAudience(work, context, {
      ...act,
      copyContent: this.informativeCopyOf(context, act),
    });
  }

  /**
   * Envío común a los responsables (y apoderados) y, si hay cuerpo de copia,
   * a los propietarios no responsables. Sin documento es un aviso sin acto.
   */
  private async sendToAudience(
    work: CaseWork,
    context: CaseContext,
    act: {
      message: SanctionMessageKind;
      document: SanctionDocument | null;
      attachments: readonly AttachedFile[];
      principalContent: (recipient: CaseRecipient) => EmailContent;
      copyContent: ((recipient: CaseRecipient) => EmailContent) | null;
    },
  ): Promise<void> {
    const audience = await this.audienceOf(work, context);
    const send = (
      recipients: readonly CaseRecipient[],
      content: (recipient: CaseRecipient) => EmailContent,
    ) =>
      this.notices.send(work, {
        process: context.process,
        message: act.message,
        document: act.document,
        extraAttachments: act.attachments,
        recipients,
        content,
      });

    await send(audience.principals, act.principalContent);
    if (audience.informed.length && act.copyContent) {
      await send(audience.informed, act.copyContent);
    }
  }

  /** Cuerpo de la copia informativa del acto, o `null` si no la genera. */
  private informativeCopyOf(
    context: CaseContext,
    act: Pick<NoticeEmailInput, 'document' | 'values'>,
  ): ((recipient: CaseRecipient) => EmailContent) | null {
    const { emails } = this.flows.policyOf(context.process.type);
    if (!emails.informativeCopy) return null;
    const emailContext = this.emailContextOf(context);
    const contentFor = (recipientName: string) =>
      emails.informativeCopy!(emailContext, { ...act, recipientName });
    if (contentFor('') === null) return null;
    return (recipient) => contentFor(recipient.name)!;
  }

  /**
   * Citación a descargos: la expide con el plazo previsto desde hoy y la
   * envía con el botón «PRESENTAR DESCARGOS» y las pruebas del expediente.
   * El plazo real lo fija la fecha de notificación (nunca antes del impreso).
   */
  async sendSummons(
    work: CaseWork,
    context: CaseContext,
    evidence: readonly AttachedFile[],
  ): Promise<SanctionDocument> {
    const expected = defenseDeadlines(
      todayInColombia(),
      context.caseFile.terms,
    );
    const until = formatLongDate(expected.defenseDeadline);
    const actValues: TemplateValues = { defenseDeadline: until };
    const summons = await this.issue(
      work,
      context,
      SanctionDocumentKind.Summons,
      actValues,
    );
    await this.notifyDocument(
      work,
      context,
      summons,
      SanctionMessageKind.Summons,
      {
        attachments: evidence,
        values: actValues,
        stageNote: SUMMONS_STAGE_NOTE,
        action: {
          label: 'PRESENTAR DESCARGOS',
          url: this.links.urlsFor(context.process.id).defenseFormUrl,
          until,
        },
      },
    );
    return summons;
  }

  /** Aviso interno (Consejo, administración o contador), con el PDF si lo hay. */
  async notifyStaff(
    work: CaseWork,
    context: CaseContext,
    recipients: readonly CaseRecipient[],
    message: SanctionMessageKind,
    notice: {
      subject: string;
      title: string;
      paragraphs: string[];
      fields?: [string, string][];
    },
    document: SanctionDocument | null = null,
  ): Promise<void> {
    await this.notices.send(work, {
      process: context.process,
      message,
      document,
      recipients,
      content: () => internalNoticeEmail(this.emailContextOf(context), notice),
    });
  }

  /**
   * Aviso sin acto adjunto a los responsables y apoderados (p. ej. el
   * recordatorio de descargos): no genera copia informativa.
   */
  async notifyRespondents(
    work: CaseWork,
    context: CaseContext,
    message: SanctionMessageKind,
    notice: Omit<Parameters<typeof ownerNoticeEmail>[1], 'recipientName'>,
  ): Promise<void> {
    const emailContext = this.emailContextOf(context);
    const { principals } = await this.audienceOf(work, context);
    await this.notices.send(work, {
      process: context.process,
      message,
      recipients: principals,
      content: (recipient) =>
        ownerNoticeEmail(emailContext, {
          ...notice,
          recipientName: recipient.name,
        }),
    });
  }

  /**
   * Recordatorio de descargos a los responsables (y apoderados), con el cuerpo
   * del flujo si lo tiene o, si no, el aviso genérico. No genera copia
   * informativa.
   */
  async remindDefense(work: CaseWork, context: CaseContext): Promise<void> {
    const deadline = formatLongDate(context.caseFile.defenseDeadline!);
    const { defenseFormUrl } = this.links.urlsFor(context.process.id);
    const { emails } = this.flows.policyOf(context.process.type);
    if (!emails.defenseReminder) {
      await this.notifyRespondents(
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
            url: defenseFormUrl,
            until: deadline,
          },
        },
      );
      return;
    }
    const reminder = emails.defenseReminder;
    const emailContext = this.emailContextOf(context);
    const values = await this.valuesOf(work, context);
    const { principals } = await this.audienceOf(work, context);
    await this.notices.send(work, {
      process: context.process,
      message: SanctionMessageKind.DefenseReminder,
      recipients: principals,
      content: (recipient) =>
        reminder(emailContext, { recipientName: recipient.name, values }),
    });
  }

  /**
   * Asigna el número de resolución (`RES-AAAA-NNN`, consecutivo compartido
   * IPA/PSC) y la fecha de expedición, y los fija en el expediente.
   */
  async assignResolutionNumber(
    work: CaseWork,
    context: CaseContext,
  ): Promise<TemplateValues & { resolutionNumber: string; issuedOn: string }> {
    const issuedOn = todayInColombia();
    const resolutionNumber = await this.resolutions.next(
      work.manager,
      work.tenantId,
      sanctionYear(),
    );
    await updateCaseFile(work.manager, context, {
      resolutionNumber,
      resolutionIssuedOn: issuedOn,
    });
    return {
      resolutionNumber,
      issuedOn,
      resolutionIssuedOn: formatLongDate(issuedOn),
    };
  }

  /**
   * Resolución de sanción: asigna el número, la expide con los plazos que
   * corren desde hoy (fecha prevista de notificación) y la envía con el
   * oficio de remisión del flujo. Los plazos del expediente se fijan con la
   * fecha real de notificación (nunca antes de lo impreso).
   */
  async sendSanctionResolution(
    work: CaseWork,
    context: CaseContext,
    kind: SanctionDocumentKind,
    council: CouncilActValues,
    values: TemplateValues = {},
  ): Promise<SanctionDocument> {
    const numbering = await this.assignResolutionNumber(work, context);
    const { resolutionNumber, issuedOn } = numbering;
    const expected = resolutionDeadlines(issuedOn, context.caseFile.terms);
    const expectedValues: TemplateValues = {
      resolutionNumber,
      resolutionIssuedOn: numbering.resolutionIssuedOn,
      appealDeadline: formatLongDate(expected.appealDeadline),
      judicialDeadline: formatLongDate(expected.judicialDeadline),
      accountingChargeOn: formatLongDate(expected.accountingChargeOn),
      ...sanctionClassValues(
        sanctionOutcomeOf(context.assessment),
        expected.accountingChargeOn,
      ),
    };
    const document = await this.issue(work, context, kind, {
      ...values,
      ...councilValues(council),
      ...expectedValues,
    });

    const emailContext = this.emailContextOf(context);
    const urls = this.links.urlsFor(context.process.id);
    const remittance =
      this.flows.policyOf(context.process.type).emails.sanctionRemittance ??
      sanctionRemittanceEmail;
    const actValues = {
      ...(await this.valuesOf(work, context)),
      ...expectedValues,
    };
    await this.sendAct(work, context, {
      message: SanctionMessageKind.Resolution,
      document,
      attachments: [],
      values: actValues,
      principalContent: (recipient) =>
        remittance(emailContext, {
          recipientName: recipient.name,
          issuedOn: formatLongDate(issuedOn),
          ownerNames: context.caseFile.ownerNames,
          resolutionNumber,
          appealFormUrl: urls.appealFormUrl,
          appealDeadline: formatLongDate(expected.appealDeadline),
          judicialDeadline: formatLongDate(expected.judicialDeadline),
          accountingChargeOn: formatLongDate(expected.accountingChargeOn),
          values: actValues,
        }),
    });
    return document;
  }

  /**
   * Resolución de no sanción (con o sin descargos): la numera, la expide,
   * cierra el expediente con el auto de cierre por revocatoria y notifica
   * ambos documentos a los responsables.
   */
  async sendNoSanctionResolution(
    work: CaseWork,
    context: CaseContext,
    council: CouncilActValues,
    values: TemplateValues,
    closureReason: string,
  ): Promise<SanctionDocument> {
    const { resolutionNumber, resolutionIssuedOn } =
      await this.assignResolutionNumber(work, context);
    const resolution = await this.issue(
      work,
      context,
      SanctionDocumentKind.NoSanctionResolution,
      {
        ...values,
        ...councilValues(council),
        resolutionNumber,
        resolutionIssuedOn,
      },
    );
    const closure = await this.closeRevoked(work, context, closureReason);
    await this.notifyDocument(
      work,
      context,
      resolution,
      SanctionMessageKind.Resolution,
      { attachments: [closure] },
    );
    return resolution;
  }

  /** Auto de cierre por revocatoria: va a la administración (y al propietario si se indica). */
  async closeRevoked(
    work: CaseWork,
    context: CaseContext,
    reason: string,
  ): Promise<SanctionDocument> {
    const closure = await this.issue(
      work,
      context,
      SanctionDocumentKind.ClosureRevoked,
    );
    await this.notifyStaff(
      work,
      context,
      await this.recipients.administratorsOf(work.manager, work.tenantId),
      SanctionMessageKind.Closure,
      {
        subject: `Expediente ${context.process.code}: sanción revocada`,
        title: 'Auto de cierre por revocatoria',
        paragraphs: [reason, 'Se adjunta el auto de cierre del expediente.'],
      },
      closure,
    );
    return closure;
  }

  /** Auto de cierre por vencimiento de términos: propietarios, apoderados, administración y Consejo. */
  async closeExpired(work: CaseWork, context: CaseContext): Promise<void> {
    const closure = await this.issue(
      work,
      context,
      SanctionDocumentKind.ClosureExpiredTerms,
    );
    await this.notifyDocument(
      work,
      context,
      closure,
      SanctionMessageKind.Closure,
    );
    await this.notifyStaff(
      work,
      context,
      await this.recipients.staffOf(work.manager, work.tenantId),
      SanctionMessageKind.Closure,
      {
        subject: `Expediente ${context.process.code}: cierre por vencimiento de términos`,
        title: 'Cierre por vencimiento de términos',
        paragraphs: [
          'El Consejo de Administración no respondió dentro del término: el expediente se cerró por vencimiento de términos.',
        ],
      },
      closure,
    );
  }

  /**
   * Paso 5.7, medida con duración: comunica sus fechas a los responsables (y
   * apoderados), sin adjunto, y la copia informativa a los propietarios no
   * responsables. 409 si el flujo no admite medidas con duración.
   */
  async notifyMeasureApplication(
    work: CaseWork,
    context: CaseContext,
  ): Promise<void> {
    const { measureApplication } = this.flows.policyOf(
      context.process.type,
    ).emails;
    if (!measureApplication) {
      throw new ConflictException(
        'Este tipo de proceso no admite medidas con duración.',
      );
    }
    const emailContext = this.emailContextOf(context);
    const values = await this.valuesOf(work, context);
    const copy = measureApplication.informativeCopy;
    await this.sendToAudience(work, context, {
      message: SanctionMessageKind.MeasureApplication,
      document: null,
      attachments: [],
      principalContent: (recipient) =>
        measureApplication.notice(emailContext, {
          recipientName: recipient.name,
          values,
        }),
      copyContent: copy
        ? (recipient) =>
            copy(emailContext, { recipientName: recipient.name, values })
        : null,
    });
  }

  /**
   * Paso 5.7: auto de cierre por cumplimiento de la medida no pecuniaria, a
   * los responsables (con copia informativa), la administración y el Consejo.
   */
  async closeMeasureFulfilled(
    work: CaseWork,
    context: CaseContext,
  ): Promise<SanctionDocument> {
    const closure = await this.issue(
      work,
      context,
      SanctionDocumentKind.ClosureMeasureFulfilled,
    );
    await this.notifyDocument(
      work,
      context,
      closure,
      SanctionMessageKind.Closure,
    );
    await this.notifyStaff(
      work,
      context,
      await this.recipients.staffOf(work.manager, work.tenantId),
      SanctionMessageKind.Closure,
      {
        subject: `Expediente ${context.process.code}: cierre por cumplimiento de la medida`,
        title: 'Cierre por cumplimiento de la medida',
        paragraphs: [
          'La sanción no pecuniaria se cumplió y el expediente quedó cerrado. Se conserva como antecedente en firme para la reincidencia.',
        ],
      },
      closure,
    );
    return closure;
  }

  /** Orden de cargue contable a la administración y aviso al contador. */
  async orderCharge(work: CaseWork, context: CaseContext): Promise<void> {
    const order = await this.issue(
      work,
      context,
      SanctionDocumentKind.AccountingOrder,
    );
    await this.notifyStaff(
      work,
      context,
      await this.recipients.administratorsOf(work.manager, work.tenantId),
      SanctionMessageKind.AccountingOrder,
      {
        subject: `Expediente ${context.process.code}: orden de cargue contable`,
        title: 'Orden de cargue contable',
        paragraphs: [
          'La sanción quedó en firme. Registre el cargue en el estado de cuenta del inmueble y marque el expediente como cargado.',
        ],
      },
      order,
    );
    await this.notifyStaff(
      work,
      context,
      await this.recipients.accountantsOf(work.manager, work.tenantId),
      SanctionMessageKind.AccountingOrder,
      {
        subject: `Expediente ${context.process.code}: cargue contable pendiente`,
        title: 'Cargue contable pendiente',
        paragraphs: [
          'Se expidió la orden de cargue contable de esta sanción. Después del cargue, marque el expediente como pendiente de pago.',
        ],
      },
    );
  }
}

export const councilValues = ({
  councilConcept,
  councilMinutesNumber,
  councilSessionDate,
}: CouncilActValues): TemplateValues => ({
  councilConcept,
  councilMinutesNumber,
  councilSessionDate: formatLongDate(councilSessionDate),
});
