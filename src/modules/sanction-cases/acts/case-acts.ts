import { Injectable } from '@nestjs/common';
import { todayInColombia } from '../../../utils/colombia-date';
import {
  type CaseEmailAction,
  type CaseEmailContext,
  formalNoticeEmail,
  SUMMONS_STAGE_NOTE,
  internalNoticeEmail,
  ownerNoticeEmail,
  sanctionRemittanceEmail,
} from '../../sanction-documents/case-emails';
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
import { caseTemplateValues } from '../flow/case-template-values';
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
      values: { ...this.valuesOf(context), ...values },
    });
  }

  valuesOf(context: CaseContext): TemplateValues {
    return caseTemplateValues(context, this.links.urlsFor(context.process.id));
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

  principalsOf(work: CaseWork, context: CaseContext): Promise<CaseRecipient[]> {
    return this.recipients.principalsOf(
      work.manager,
      work.tenantId,
      context.process.propertyId,
      context.caseFile.owners,
    );
  }

  /** Notifica un acto al propietario y a los apoderados con el PDF adjunto. */
  async notifyDocument(
    work: CaseWork,
    context: CaseContext,
    document: SanctionDocument,
    message: SanctionMessageKind,
    { attachments = [], action, stageNote }: NotifyDocumentOptions = {},
  ): Promise<void> {
    const emailContext = this.emailContextOf(context);
    await this.notices.send(work, {
      process: context.process,
      message,
      document,
      extraAttachments: attachments,
      recipients: await this.principalsOf(work, context),
      content: (recipient) =>
        formalNoticeEmail(emailContext, {
          recipientName: recipient.name,
          documentTitle: document.title,
          issuedOn: formatLongDate(document.issuedOn),
          action,
          stageNote,
        }),
    });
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
    const summons = await this.issue(
      work,
      context,
      SanctionDocumentKind.Summons,
      {
        defenseDeadline: until,
      },
    );
    await this.notifyDocument(
      work,
      context,
      summons,
      SanctionMessageKind.Summons,
      {
        attachments: evidence,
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

  /** Aviso al propietario y a los apoderados sin acto adjunto. */
  async notifyOwners(
    work: CaseWork,
    context: CaseContext,
    message: SanctionMessageKind,
    notice: Omit<Parameters<typeof ownerNoticeEmail>[1], 'recipientName'>,
  ): Promise<void> {
    const emailContext = this.emailContextOf(context);
    await this.notices.send(work, {
      process: context.process,
      message,
      recipients: await this.principalsOf(work, context),
      content: (recipient) =>
        ownerNoticeEmail(emailContext, {
          ...notice,
          recipientName: recipient.name,
        }),
    });
  }

  /**
   * Resolución de sanción: asigna el número, la expide con los plazos que
   * corren desde hoy (fecha prevista de notificación) y la envía con el
   * [OFICIO DE REMISIÓN DE SANCIÓN]. Los plazos del expediente se fijan con
   * la fecha real de notificación (nunca antes de lo impreso).
   */
  async sendSanctionResolution(
    work: CaseWork,
    context: CaseContext,
    kind: SanctionDocumentKind,
    council: CouncilActValues,
    values: TemplateValues = {},
  ): Promise<SanctionDocument> {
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
    const expected = resolutionDeadlines(issuedOn, context.caseFile.terms);
    const document = await this.issue(work, context, kind, {
      ...values,
      ...councilValues(council),
      appealDeadline: formatLongDate(expected.appealDeadline),
      judicialDeadline: formatLongDate(expected.judicialDeadline),
      accountingChargeOn: formatLongDate(expected.accountingChargeOn),
    });

    const emailContext = this.emailContextOf(context);
    const urls = this.links.urlsFor(context.process.id);
    await this.notices.send(work, {
      process: context.process,
      message: SanctionMessageKind.Resolution,
      document,
      recipients: await this.principalsOf(work, context),
      content: (recipient) =>
        sanctionRemittanceEmail(emailContext, {
          recipientName: recipient.name,
          issuedOn: formatLongDate(issuedOn),
          ownerNames: context.caseFile.ownerNames,
          resolutionNumber,
          appealFormUrl: urls.appealFormUrl,
          appealDeadline: formatLongDate(expected.appealDeadline),
          judicialDeadline: formatLongDate(expected.judicialDeadline),
          accountingChargeOn: formatLongDate(expected.accountingChargeOn),
        }),
    });
    return document;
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
