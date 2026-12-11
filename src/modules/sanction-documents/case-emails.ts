import {
  button,
  type EmailBlock,
  type EmailContent,
  field,
  link,
  paragraph,
} from '../../shared/notifications/email/templates/email-layout';
import type { SanctionDocument } from '../sanction-cases/entities/sanction-document.entity';
import { formatLongDate } from './template-formatters';
import type { TemplateValues } from './template-variables';

/** Datos del expediente que comparten todos sus correos. */
export interface CaseEmailContext {
  tenantName: string;
  processCode: string;
  unitLocation: string;
  reason: string;
  /** [ENLACE CONSULTA EXPEDIENTE]. */
  caseStatusUrl: string;
}

/** Botón de acción del propietario (formulario público) con su fecha límite. */
export interface CaseEmailAction {
  label: string;
  url: string;
  /** Fecha límite ya formateada («24 de diciembre de 2026»). */
  until: string;
}

export interface FormalNoticeInput {
  recipientName: string;
  documentTitle: string;
  /** [FECHA DOCUMENTO] ya formateada. */
  issuedOn: string;
  action?: CaseEmailAction;
  /** Párrafo propio de la etapa (p. ej. el derecho a presentar descargos). */
  stageNote?: string;
}

const LEGAL_FOOTER =
  'Este es un mensaje automático de notificación legal. Por favor, no lo ignore.';

/**
 * [EMAIL DESCARGOS] adaptado a la etapa: notificación formal de un acto del
 * expediente al propietario o al apoderado, con el PDF adjunto.
 */
export function formalNoticeEmail(
  context: CaseEmailContext,
  input: FormalNoticeInput,
): EmailContent {
  const blocks: EmailBlock[] = [
    paragraph(`Estimado(a) ${input.recipientName}:`),
    paragraph(
      `La Administración y el Consejo de Administración del ${context.tenantName}, en cumplimiento de los principios de publicidad y debido proceso, proceden a realizar la NOTIFICACIÓN FORMAL del siguiente acto administrativo:`,
    ),
    field('Documento', input.documentTitle),
    field('Expediente', context.processCode),
    field('Fecha de emisión', input.issuedOn),
    field('Motivo', context.reason),
  ];
  if (input.action) {
    blocks.push(
      button(input.action.label, input.action.url),
      paragraph(`Disponible hasta el ${input.action.until}.`),
    );
  }
  blocks.push(
    paragraph(
      'Encontrará adjunto a este mensaje un archivo en formato PDF que contiene el documento íntegro de la decisión. Le solicitamos descargarlo y leerlo atentamente.',
    ),
  );
  if (input.stageNote) blocks.push(paragraph(input.stageNote));
  blocks.push(
    link(
      'Puede consultar el estado de su expediente en el siguiente enlace:',
      context.caseStatusUrl,
    ),
    paragraph(
      'Para cualquier duda adicional, puede acercarse a la oficina de administración en los horarios de atención establecidos.',
    ),
    paragraph(LEGAL_FOOTER),
  );
  return {
    subject: `NOTIFICACIÓN - Proceso Sancionatorio - ${context.unitLocation}`,
    title: input.documentTitle,
    blocks,
  };
}

/** Lo que el motor entrega al correo de un acto notificado (un correo por persona). */
export interface NoticeEmailInput {
  recipientName: string;
  document: Pick<SanctionDocument, 'kind' | 'title' | 'issuedOn'>;
  /** Variables del expediente y del acto. */
  values: TemplateValues;
  action?: CaseEmailAction;
  stageNote?: string;
}

/**
 * Cuerpos de los correos de los actos de cada flujo: la notificación a los
 * destinatarios principales y, si el flujo la tiene, la copia informativa
 * (sin enlaces a los formularios) a quienes no son responsables.
 */
export interface CaseNoticeEmails {
  formalNotice(
    context: CaseEmailContext,
    input: NoticeEmailInput,
  ): EmailContent;
  /** `null` si el acto no genera copia informativa. */
  informativeCopy?(
    context: CaseEmailContext,
    input: NoticeEmailInput,
  ): EmailContent | null;
  /**
   * Cuerpo del correo con la resolución de sanción adjunta; sin él, el
   * [OFICIO DE REMISIÓN DE SANCIÓN] de IPA (`sanctionRemittanceEmail`).
   */
  sanctionRemittance?: (
    context: CaseEmailContext,
    input: SanctionRemittanceInput,
  ) => EmailContent;
  /** Recordatorio de descargos; sin él, el motor envía el aviso genérico. */
  defenseReminder?: (
    context: CaseEmailContext,
    input: ReminderEmailInput,
  ) => EmailContent;
  /**
   * Comunicación de las fechas de una medida con duración (aviso sin acto) y,
   * si el flujo la prevé, su copia informativa. Sin ella, el flujo no admite
   * medidas con duración.
   */
  measureApplication?: {
    notice: (
      context: CaseEmailContext,
      input: ReminderEmailInput,
    ) => EmailContent;
    informativeCopy?: (
      context: CaseEmailContext,
      input: ReminderEmailInput,
    ) => EmailContent;
  };
}

/** Aviso sin acto a un responsable (p. ej. el recordatorio de descargos). */
export interface ReminderEmailInput {
  recipientName: string;
  /** Variables del expediente (incluye [FECHA LIMITE DESCARGOS] y el enlace). */
  values: TemplateValues;
}

/** Correos del flujo IPA: notificación formal al propietario o al apoderado. */
export const IPA_NOTICE_EMAILS: CaseNoticeEmails = {
  formalNotice: (context, { recipientName, document, action, stageNote }) =>
    formalNoticeEmail(context, {
      recipientName,
      documentTitle: document.title,
      issuedOn: formatLongDate(document.issuedOn),
      action,
      stageNote,
    }),
};

/** Nota de la citación: derecho de defensa y plazo judicial (art. 29 C. P. y art. 62 Ley 675). */
export const SUMMONS_STAGE_NOTE =
  'De acuerdo con el artículo 29 de la Constitución Política (debido proceso), usted tiene derecho a presentar descargos; el término para hacerlo empieza a correr el día hábil siguiente a la recepción de este mensaje de datos. Si se le impone una sanción, el término para impugnarla ante un juez civil es el previsto en el artículo 62 de la Ley 675 de 2001, contado desde la notificación de la resolución o, si presenta recurso de reposición, desde la notificación de la respuesta del Consejo de Administración.';

export interface SanctionRemittanceInput {
  recipientName: string;
  issuedOn: string;
  ownerNames: string;
  resolutionNumber: string;
  appealFormUrl: string;
  appealDeadline: string;
  judicialDeadline: string;
  accountingChargeOn: string;
  /** Variables del expediente y de la resolución (las usa el oficio PSC). */
  values: TemplateValues;
}

/** [OFICIO DE REMISIÓN DE SANCIÓN]: cuerpo del correo con la resolución adjunta. */
export function sanctionRemittanceEmail(
  context: CaseEmailContext,
  input: SanctionRemittanceInput,
): EmailContent {
  return {
    subject: `NOTIFICACIÓN - Resolución de sanción - ${context.unitLocation}`,
    title: 'Notificación y entrega de Resolución de Sanción',
    blocks: [
      paragraph(`Estimado(a) ${input.recipientName}:`),
      field('Fecha', input.issuedOn),
      field('Expediente No', context.processCode),
      field('Para', input.ownerNames),
      field('Unidad privada', context.unitLocation),
      paragraph(
        `Por medio de la presente, la Administración y el Consejo de Administración del ${context.tenantName} proceden a realizar la notificación formal de la decisión adoptada respecto al proceso sancionatorio adelantado en contra de su unidad privada.`,
      ),
      paragraph(
        `Adjunto a este oficio encontrará la Resolución de Sanción No. ${input.resolutionNumber}, mediante la cual se resuelve imponer una sanción consistente en: ${context.reason}.`,
      ),
      paragraph(
        `Términos para la impugnación: podrá presentar su recurso de reposición ante el Consejo de Administración hasta el ${input.appealDeadline}. Si no lo presenta, podrá acudir ante la justicia ordinaria (Juez Civil) antes del ${input.judicialDeadline}; si lo presenta, el plazo de un mes calendario para acudir al juez se contará desde la notificación de la respuesta del Consejo, de conformidad con el artículo 62 de la Ley 675 de 2001.`,
      ),
      button('PRESENTAR REPOSICIÓN', input.appealFormUrl),
      paragraph(
        `Si no presenta recurso de reposición ni impugnación judicial, después del ${input.judicialDeadline} la sanción quedará en firme y será plenamente exigible por la copropiedad.`,
      ),
      paragraph(
        `Le recordamos que el valor de la sanción pecuniaria será cargado en su próximo estado de cuenta después del ${input.accountingChargeOn} (si presenta recurso de reposición, la fecha se recalculará desde la notificación de la respuesta del Consejo). Usted podrá realizar el pago a través de los canales habituales (PSE, transferencia bancaria o corresponsal bancario), indicando la referencia de pago de su inmueble.`,
      ),
      paragraph(
        `El Consejo de Administración reitera que estas medidas buscan exclusivamente garantizar la sana convivencia, la seguridad y la valorización de nuestro patrimonio común en ${context.tenantName}.`,
      ),
      link(
        'Puede consultar el estado de su expediente en el siguiente enlace:',
        context.caseStatusUrl,
      ),
    ],
  };
}

export interface InternalNoticeInput {
  subject: string;
  title: string;
  paragraphs: string[];
  fields?: [label: string, value: string][];
}

/** Aviso interno al Consejo, al administrador o al contador. */
export function internalNoticeEmail(
  context: Pick<CaseEmailContext, 'processCode' | 'unitLocation'>,
  input: InternalNoticeInput,
): EmailContent {
  return {
    subject: input.subject,
    title: input.title,
    blocks: [
      field('Expediente', context.processCode),
      field('Unidad privada', context.unitLocation),
      ...(input.fields ?? []).map(([label, value]) => field(label, value)),
      ...input.paragraphs.map(paragraph),
    ],
  };
}

export interface StaffNoticeInput {
  recipientName: string;
  /** [ASUNTO AVISO]. */
  subject: string;
  /** [TEXTO AVISO]: uno o varios párrafos. */
  paragraphs: string[];
  /** [ESTADO EXPEDIENTE]. */
  statusLabel: string;
  /** [ENLACE EXPEDIENTE ZEWA]. */
  caseUrl: string;
}

/**
 * [EMAIL-AVISOS INTERNOS PSC]: aviso a la administración, al Consejo, al
 * comité o al contador, con el enlace a la ficha del expediente en ZEWA.
 */
export function staffNoticeEmail(
  context: Pick<CaseEmailContext, 'processCode' | 'unitLocation'>,
  input: StaffNoticeInput,
): EmailContent {
  return {
    subject: `${input.subject} – Expediente ${context.processCode} – ${context.unitLocation}`,
    title: input.subject,
    blocks: [
      paragraph(`Hola, ${input.recipientName}:`),
      ...input.paragraphs.map(paragraph),
      field('Expediente', context.processCode),
      field('Unidad privada', context.unitLocation),
      field('Estado actual', input.statusLabel),
      button('VER EXPEDIENTE', input.caseUrl),
      paragraph(
        'Este aviso es informativo. Las acciones del expediente se realizan en ZEWA con su usuario y según los permisos de su rol.',
      ),
    ],
  };
}

/** Recordatorio o aviso al propietario sin acto adjunto. */
export function ownerNoticeEmail(
  context: CaseEmailContext,
  input: {
    recipientName: string;
    subject: string;
    title: string;
    paragraphs: string[];
    action?: CaseEmailAction;
  },
): EmailContent {
  return {
    subject: input.subject,
    title: input.title,
    blocks: [
      paragraph(`Estimado(a) ${input.recipientName}:`),
      field('Expediente', context.processCode),
      field('Unidad privada', context.unitLocation),
      ...input.paragraphs.map(paragraph),
      ...(input.action
        ? [
            button(input.action.label, input.action.url),
            paragraph(`Disponible hasta el ${input.action.until}.`),
          ]
        : []),
      link(
        'Puede consultar el estado de su expediente en el siguiente enlace:',
        context.caseStatusUrl,
      ),
    ],
  };
}
