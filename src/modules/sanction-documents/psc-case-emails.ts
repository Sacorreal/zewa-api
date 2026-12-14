import {
  button,
  type EmailBlock,
  type EmailContent,
  field,
  link,
  paragraph,
} from '../../shared/notifications/email/templates/email-layout';
import { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import type {
  CaseEmailContext,
  CaseNoticeEmails,
  NoticeEmailInput,
  ReminderEmailInput,
  SanctionRemittanceInput,
} from './case-emails';
import { formatLongDate } from './template-formatters';
import {
  type ResolvedVariables,
  resolveTemplateVariables,
  type TemplateValues,
  type TemplateVariable,
} from './template-variables';

/** Filas de la tabla de usos de [EMAIL-NOTIFICACION PSC]. */
export enum PscNoticeUse {
  ConciliationInvitation = 'CONCILIATION_INVITATION',
  /** La misma invitación para la parte afectada, sin el enlace de renuncia. */
  ConciliationInvitationAffectedParty = 'CONCILIATION_INVITATION_AFFECTED_PARTY',
  ConciliationCancelled = 'CONCILIATION_CANCELLED',
  ConciliationClosure = 'CONCILIATION_CLOSURE',
  NoSanction = 'NO_SANCTION',
  AppealDismissed = 'APPEAL_DISMISSED',
  AppealGranted = 'APPEAL_GRANTED',
  ClosureExpiredTerms = 'CLOSURE_EXPIRED_TERMS',
  ClosurePaid = 'CLOSURE_PAID',
  ClosureMeasureFulfilled = 'CLOSURE_MEASURE_FULFILLED',
  MeasureApplication = 'MEASURE_APPLICATION',
  DefenseReminder = 'DEFENSE_REMINDER',
}

export interface PscNoticeUseRule {
  /** [DOCUMENTO NOTIFICADO]. */
  notifiedDocument: string;
  /** [EMISOR NOTIFICACION]. */
  notifier: string;
  /** [INDICACIONES DOCUMENTO]; lanza si falta una de sus variables. */
  instructions: (values: TemplateValues) => EmailBlock[];
  /** Lleva un PDF adjunto (si no, se omite la instrucción del adjunto). */
  attachment: boolean;
  /** Incluye [ENLACE CONSULTA EXPEDIENTE]. */
  caseStatusLink: boolean;
  /** Genera la copia informativa a los propietarios no responsables. */
  informativeCopy: boolean;
}

const COUNCIL_NOTIFIER = 'La Administración y el Consejo de Administración';
const COMMITTEE_NOTIFIER = 'El Comité de Convivencia';
const ADMINISTRATION_NOTIFIER = 'La Administración';

/** Fila con sus variables declaradas: si falta alguna, el correo no se genera. */
function withVariables<K extends TemplateVariable>(
  variables: readonly K[],
  render: (values: ResolvedVariables<K>) => EmailBlock[],
): (values: TemplateValues) => EmailBlock[] {
  return (values) => render(resolveTemplateVariables(variables, values));
}

const plain = (text: string) => () => [paragraph(text)];

const invitationParagraph = withVariables(
  [
    'conciliationHearingDate',
    'conciliationHearingTime',
    'conciliationHearingPlace',
  ],
  (v) => [
    paragraph(
      `El Comité de Convivencia lo invita a una audiencia de conciliación el ${v.conciliationHearingDate} a las ${v.conciliationHearingTime} en ${v.conciliationHearingPlace}, para buscar un acuerdo amistoso antes de continuar con el proceso sancionatorio.`,
    ),
  ],
);

/**
 * Tabla de usos de [EMAIL-NOTIFICACION PSC] (FLUJO PSC, plantillas). Los
 * correos de la conciliación no llevan [ENLACE CONSULTA EXPEDIENTE]: la
 * consulta pública existe desde la citación, y la parte afectada no consulta
 * el expediente (CA-16).
 */
export const PSC_NOTICE_USES: Readonly<Record<PscNoticeUse, PscNoticeUseRule>> =
  {
    [PscNoticeUse.ConciliationInvitation]: {
      notifiedDocument: 'Invitación a audiencia de conciliación',
      notifier: COMMITTEE_NOTIFIER,
      instructions: (values) => [
        ...invitationParagraph(values),
        ...withVariables(['conciliationWaiverUrl'], (v) => [
          link(
            'Si prefiere no conciliar y continuar directamente con el proceso, puede renunciar por escrito en este enlace (la renuncia es definitiva para este expediente):',
            v.conciliationWaiverUrl,
          ),
        ])(values),
      ],
      attachment: true,
      caseStatusLink: false,
      informativeCopy: false,
    },
    [PscNoticeUse.ConciliationInvitationAffectedParty]: {
      notifiedDocument: 'Invitación a audiencia de conciliación',
      notifier: COMMITTEE_NOTIFIER,
      instructions: invitationParagraph,
      attachment: true,
      caseStatusLink: false,
      informativeCopy: false,
    },
    [PscNoticeUse.ConciliationCancelled]: {
      notifiedDocument: 'Cancelación de la audiencia de conciliación',
      notifier: COMMITTEE_NOTIFIER,
      instructions: withVariables(['conciliationHearingDate'], (v) => [
        paragraph(
          `La audiencia de conciliación programada para el ${v.conciliationHearingDate} se cancela porque el investigado renunció a la conciliación. El caso continuará con el proceso sancionatorio ante el Consejo de Administración.`,
        ),
      ]),
      attachment: false,
      caseStatusLink: false,
      informativeCopy: false,
    },
    [PscNoticeUse.ConciliationClosure]: {
      notifiedDocument: 'Auto de cierre por acuerdo de conciliación',
      notifier: COMMITTEE_NOTIFIER,
      instructions: plain(
        'Con el acuerdo logrado en la audiencia, el expediente queda cerrado sin sanción. Le recordamos que el incumplimiento de los compromisos adquiridos puede dar lugar a un nuevo proceso sancionatorio.',
      ),
      attachment: true,
      caseStatusLink: false,
      informativeCopy: true,
    },
    [PscNoticeUse.NoSanction]: {
      notifiedDocument: 'Resolución de no sanción',
      notifier: COUNCIL_NOTIFIER,
      instructions: plain(
        'El Consejo de Administración decidió no imponer la sanción. El expediente queda cerrado y archivado; no requiere ninguna acción de su parte.',
      ),
      attachment: true,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.AppealDismissed]: {
      notifiedDocument: 'Decisión del recurso de reposición',
      notifier: COUNCIL_NOTIFIER,
      instructions: withVariables(['judicialDeadline'], (v) => [
        paragraph(
          `El Consejo de Administración confirmó la sanción. Con esta decisión se agota la vía interna; conserva la posibilidad de acudir ante un Juez Civil antes del ${v.judicialDeadline}.`,
        ),
      ]),
      attachment: true,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.AppealGranted]: {
      notifiedDocument: 'Decisión del recurso de reposición',
      notifier: COUNCIL_NOTIFIER,
      instructions: plain(
        'El Consejo de Administración revocó la sanción. El expediente queda cerrado y archivado; no requiere ninguna acción de su parte.',
      ),
      attachment: true,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.ClosureExpiredTerms]: {
      notifiedDocument: 'Auto de cierre por vencimiento de términos',
      notifier: COUNCIL_NOTIFIER,
      instructions: plain(
        'El expediente se cerró sin sanción porque venció el plazo para adoptar una decisión. No requiere ninguna acción de su parte.',
      ),
      attachment: true,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.ClosurePaid]: {
      notifiedDocument: 'Auto de cierre por pago',
      notifier: COUNCIL_NOTIFIER,
      instructions: plain(
        'Se verificó el pago de la sanción y el expediente queda cerrado y archivado.',
      ),
      attachment: true,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.ClosureMeasureFulfilled]: {
      notifiedDocument: 'Auto de cierre por cumplimiento de la medida',
      notifier: COUNCIL_NOTIFIER,
      instructions: plain(
        'La medida impuesta se cumplió y el expediente queda cerrado y archivado.',
      ),
      attachment: true,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.MeasureApplication]: {
      notifiedDocument: 'Aplicación de la medida',
      notifier: ADMINISTRATION_NOTIFIER,
      instructions: withVariables(
        [
          'nonPecuniaryMeasure',
          'measureStartsOn',
          'measureEndsOn',
          'resolutionNumber',
        ],
        (v) => [
          paragraph(
            `La medida ${v.nonPecuniaryMeasure} se aplicará desde el ${v.measureStartsOn} hasta el ${v.measureEndsOn}, conforme a la Resolución No. ${v.resolutionNumber}.`,
          ),
        ],
      ),
      attachment: false,
      caseStatusLink: true,
      informativeCopy: true,
    },
    [PscNoticeUse.DefenseReminder]: {
      notifiedDocument: 'Recordatorio del plazo para presentar descargos',
      notifier: ADMINISTRATION_NOTIFIER,
      instructions: withVariables(
        ['defenseDeadline', 'defenseFormUrl'],
        (v) => [
          paragraph(
            `Le recordamos que el plazo para presentar sus descargos vence el ${v.defenseDeadline}.`,
          ),
          button('PRESENTAR DESCARGOS', v.defenseFormUrl),
        ],
      ),
      attachment: false,
      caseStatusLink: true,
      informativeCopy: false,
    },
  };

/** Uso de la tabla que corresponde a cada acto PSC notificado a los responsables. */
const USE_BY_DOCUMENT: Partial<Record<SanctionDocumentKind, PscNoticeUse>> = {
  [SanctionDocumentKind.NoSanctionResolution]: PscNoticeUse.NoSanction,
  [SanctionDocumentKind.AppealDismissed]: PscNoticeUse.AppealDismissed,
  [SanctionDocumentKind.AppealGranted]: PscNoticeUse.AppealGranted,
  [SanctionDocumentKind.ClosureExpiredTerms]: PscNoticeUse.ClosureExpiredTerms,
  [SanctionDocumentKind.ClosurePaid]: PscNoticeUse.ClosurePaid,
  [SanctionDocumentKind.ClosureMeasureFulfilled]:
    PscNoticeUse.ClosureMeasureFulfilled,
  [SanctionDocumentKind.ConciliationInvitation]:
    PscNoticeUse.ConciliationInvitation,
  [SanctionDocumentKind.ClosureConciliated]: PscNoticeUse.ConciliationClosure,
};

export const pscNoticeUseOf = (
  kind: SanctionDocumentKind,
): PscNoticeUse | null => USE_BY_DOCUMENT[kind] ?? null;

const SANCTION_RESOLUTIONS = new Set<SanctionDocumentKind>([
  SanctionDocumentKind.SanctionResolutionWithDefense,
  SanctionDocumentKind.SanctionResolutionWithoutDefense,
]);

/**
 * [DOCUMENTO NOTIFICADO] de un acto: el de la tabla de usos; la citación y la
 * resolución de sanción, que tienen cuerpo propio, se nombran como en la copia
 * informativa; cualquier otro acto, por su título.
 */
export function pscNotifiedDocument({
  document,
  values,
}: Pick<NoticeEmailInput, 'document' | 'values'>): string {
  const use = pscNoticeUseOf(document.kind);
  if (use) return PSC_NOTICE_USES[use].notifiedDocument;
  if (document.kind === SanctionDocumentKind.Summons) {
    return 'Citación a descargos';
  }
  if (SANCTION_RESOLUTIONS.has(document.kind)) {
    const { resolutionNumber } = resolveTemplateVariables(
      ['resolutionNumber'],
      values,
    );
    return `Resolución de sanción ${resolutionNumber}`;
  }
  return document.title;
}

export interface PscNotificationInput {
  recipientName: string;
  use: PscNoticeUse;
  values: TemplateValues;
  /** [FECHA DOCUMENTO], si el correo lleva un acto. */
  issuedOn?: string;
}

const LEGAL_FOOTER =
  'Este es un mensaje automático de notificación legal. Por favor, no lo ignore.';
const CONTACT_NOTE =
  'Para cualquier duda adicional, puede responder a este correo o acercarse a la oficina de administración en los horarios de atención establecidos.';

interface NotificationParts {
  recipientName: string;
  notifiedDocument: string;
  notifier: string;
  issuedOn: string | null;
  instructions: EmailBlock[];
  attachment: boolean;
  caseStatusLink: boolean;
}

function notificationEmail(
  context: CaseEmailContext,
  parts: NotificationParts,
): EmailContent {
  const instructions: EmailBlock[] = [];
  if (parts.attachment) {
    instructions.push(
      paragraph(
        'Adjunto: encontrará adjunto a este mensaje un archivo en formato PDF con el documento íntegro. Le solicitamos descargarlo y leerlo atentamente.',
      ),
    );
  }
  if (parts.caseStatusLink) {
    instructions.push(
      link(
        'Consulta del expediente: puede consultar el estado de su expediente y la etapa en la que se encuentra en el siguiente enlace:',
        context.caseStatusUrl,
      ),
    );
  }
  instructions.push(
    paragraph(
      'Constancia de notificación: de acuerdo con la Ley 527 de 1999, este mensaje de datos y su registro de envío constituyen constancia de la notificación.',
    ),
  );
  return {
    subject: `NOTIFICACIÓN – ${parts.notifiedDocument} – ${context.unitLocation} – Expediente ${context.processCode}`,
    title: parts.notifiedDocument,
    blocks: [
      paragraph(`Estimado(a) ${parts.recipientName}:`),
      paragraph(
        `${parts.notifier} del ${context.tenantName}, en cumplimiento de los principios de publicidad y debido proceso, realiza la NOTIFICACIÓN FORMAL del siguiente documento:`,
      ),
      field('Documento', parts.notifiedDocument),
      field('Expediente', context.processCode),
      field('Unidad privada', context.unitLocation),
      ...(parts.issuedOn ? [field('Fecha de emisión', parts.issuedOn)] : []),
      ...parts.instructions,
      ...instructions,
      paragraph(CONTACT_NOTE),
      paragraph(LEGAL_FOOTER),
    ],
  };
}

/**
 * [EMAIL-NOTIFICACION PSC] para una fila de la tabla de usos (con o sin acto
 * adjunto). Lanza `MissingTemplateVariablesError` si falta una variable.
 */
export function pscNotificationEmail(
  context: CaseEmailContext,
  input: PscNotificationInput,
): EmailContent {
  const rule = PSC_NOTICE_USES[input.use];
  return notificationEmail(context, {
    recipientName: input.recipientName,
    notifiedDocument: rule.notifiedDocument,
    notifier: rule.notifier,
    issuedOn: rule.attachment ? (input.issuedOn ?? null) : null,
    instructions: rule.instructions(input.values),
    attachment: rule.attachment,
    caseStatusLink: rule.caseStatusLink,
  });
}

const SUMMONS_DOCUMENT =
  'Citación a descargos — Proceso sancionatorio de convivencia';

/**
 * [EMAIL-DESCARGOS PSC]: notificación de la citación a los responsables, con
 * el botón del formulario de descargos y el PDF adjunto. Lanza
 * `MissingTemplateVariablesError` si falta una variable.
 */
export function pscSummonsEmail(
  context: CaseEmailContext,
  input: Pick<NoticeEmailInput, 'recipientName' | 'document' | 'values'>,
): EmailContent {
  const v = resolveTemplateVariables(
    [
      'occurredOn',
      'occurredPlace',
      'conduct',
      'defenseDeadline',
      'defenseFormUrl',
    ],
    input.values,
  );
  return {
    subject: `NOTIFICACIÓN – Citación a descargos – Proceso sancionatorio de convivencia – ${context.unitLocation} – Expediente ${context.processCode}`,
    title: SUMMONS_DOCUMENT,
    blocks: [
      paragraph(`Estimado(a) ${input.recipientName}:`),
      paragraph(
        `La Administración y el Consejo de Administración del ${context.tenantName}, en cumplimiento de los principios de publicidad y debido proceso, proceden a realizar la NOTIFICACIÓN FORMAL del siguiente acto:`,
      ),
      field('Documento', SUMMONS_DOCUMENT),
      field('Expediente', context.processCode),
      field('Unidad privada', context.unitLocation),
      field('Fecha de emisión', formatLongDate(input.document.issuedOn)),
      field('Hechos', `ocurridos el ${v.occurredOn} en ${v.occurredPlace}`),
      field('Conducta', v.conduct),
      field('Plazo para presentar descargos', `hasta el ${v.defenseDeadline}`),
      button('PRESENTAR DESCARGOS', v.defenseFormUrl),
      paragraph('Instrucciones importantes:'),
      paragraph(
        '1. Adjunto: encontrará adjunto a este mensaje un archivo en formato PDF con el documento íntegro de la citación, que contiene los hechos, las pruebas, la norma infringida y la sanción que podría imponerse. Le solicitamos descargarlo y leerlo atentamente.',
      ),
      paragraph(
        '2. Derecho a la defensa: de acuerdo con el artículo 29 de la Constitución Política, usted puede explicar lo sucedido, controvertir las pruebas y aportar las que considere necesarias. El término para presentar descargos empieza a correr el día hábil siguiente al envío de este mensaje de datos.',
      ),
      paragraph(
        `3. Canal de recepción: presente sus descargos y soportes por el formulario del botón «PRESENTAR DESCARGOS», disponible hasta el ${v.defenseDeadline}. Si no puede usarlo, radique su escrito en físico en la oficina de administración dentro del mismo plazo.`,
      ),
      link(
        '4. Consulta del expediente: puede consultar el estado de su expediente y las pruebas en el siguiente enlace:',
        context.caseStatusUrl,
      ),
      paragraph(
        '5. Constancia de notificación: de acuerdo con la Ley 527 de 1999, este mensaje de datos y su registro de envío constituyen constancia de la notificación.',
      ),
      paragraph(CONTACT_NOTE),
      paragraph(LEGAL_FOOTER),
    ],
  };
}

/**
 * [OFICIO-REMISION-SANCION PSC] (formato FR-PS-09): cuerpo del correo con la
 * resolución de sanción adjunta, para la multa o la medida no pecuniaria
 * ([DESCRIPCION SANCION], [AVISO EJECUCION SANCION]). Lanza
 * `MissingTemplateVariablesError` si falta una variable.
 */
export function pscSanctionRemittanceEmail(
  context: CaseEmailContext,
  input: SanctionRemittanceInput,
): EmailContent {
  const v = resolveTemplateVariables(
    ['respondentNames', 'sanctionDescription', 'conduct', 'enforcementNotice'],
    input.values,
  );
  return {
    subject: `NOTIFICACIÓN – Resolución de sanción ${input.resolutionNumber} – Expediente ${context.processCode} – ${context.unitLocation}`,
    title: 'Notificación y entrega de Resolución de Sanción',
    blocks: [
      paragraph(`Estimado(a) ${input.recipientName}:`),
      field('Fecha', input.issuedOn),
      field('Expediente No', context.processCode),
      field('Unidad privada', context.unitLocation),
      paragraph('1. Comunicación oficial'),
      paragraph(
        `Por medio de la presente, la Administración y el Consejo de Administración del ${context.tenantName} proceden a realizar la notificación formal de la decisión adoptada en el proceso sancionatorio de convivencia adelantado respecto de la unidad privada ${context.unitLocation}.`,
      ),
      paragraph(
        `Adjunta a este mensaje, en formato PDF, encontrará la Resolución de Sanción No. ${input.resolutionNumber}, mediante la cual se resuelve imponer a ${v.respondentNames} ${v.sanctionDescription}, por la conducta ${v.conduct}. Le solicitamos descargarla y leerla atentamente.`,
      ),
      paragraph('2. Términos para la impugnación (advertencia legal)'),
      paragraph(
        `Podrá presentar recurso de reposición ante el Consejo de Administración hasta el ${input.appealDeadline} por medio del siguiente formulario o, si no puede usarlo, radicando su escrito en físico en la oficina de administración dentro del mismo plazo:`,
      ),
      button('PRESENTAR REPOSICIÓN', input.appealFormUrl),
      paragraph(
        `De conformidad con el artículo 62 de la Ley 675 de 2001, también podrá impugnar la sanción ante la justicia ordinaria (Juez Civil) antes del ${input.judicialDeadline}. El recurso de reposición no suspende ni amplía este término.`,
      ),
      paragraph(
        `Después del ${input.judicialDeadline}, sin que se haya interpuesto la respectiva impugnación judicial, la sanción quedará en firme y será plenamente exigible por la copropiedad.`,
      ),
      paragraph('3. Ejecución de la sanción'),
      paragraph(v.enforcementNotice),
      paragraph('4. Consulta del expediente'),
      link(
        'Puede consultar en cualquier momento el estado del expediente, sus pruebas y la etapa en la que se encuentra en el siguiente enlace:',
        context.caseStatusUrl,
      ),
      paragraph('5. Disposición al diálogo'),
      paragraph(
        `El Consejo de Administración reitera que estas medidas buscan exclusivamente garantizar la sana convivencia, la seguridad y la valorización de nuestro patrimonio común en ${context.tenantName}.`,
      ),
      paragraph(
        'De acuerdo con la Ley 527 de 1999, este mensaje de datos y su registro de envío constituyen constancia de la notificación.',
      ),
      paragraph(LEGAL_FOOTER),
    ],
  };
}

/**
 * Notificación de un acto PSC a los responsables: la citación con su cuerpo
 * propio; los demás, con su fila de la tabla de usos o, si no la tienen, con
 * su título, el emisor por defecto y la acción y la nota de la etapa que
 * indique el motor.
 */
function pscActNotification(
  context: CaseEmailContext,
  input: NoticeEmailInput,
): EmailContent {
  if (input.document.kind === SanctionDocumentKind.Summons) {
    return pscSummonsEmail(context, input);
  }
  const issuedOn = formatLongDate(input.document.issuedOn);
  const use = pscNoticeUseOf(input.document.kind);
  if (use) {
    return pscNotificationEmail(context, {
      recipientName: input.recipientName,
      use,
      values: input.values,
      issuedOn,
    });
  }
  const instructions: EmailBlock[] = [];
  if (input.action) {
    instructions.push(
      button(input.action.label, input.action.url),
      paragraph(`Disponible hasta el ${input.action.until}.`),
    );
  }
  if (input.stageNote) instructions.push(paragraph(input.stageNote));
  return notificationEmail(context, {
    recipientName: input.recipientName,
    notifiedDocument: pscNotifiedDocument(input),
    notifier: COUNCIL_NOTIFIER,
    issuedOn,
    instructions,
    attachment: true,
    caseStatusLink: true,
  });
}

/**
 * [EMAIL-COPIA INFORMATIVA PSC]: el mismo acto a los propietarios (y sus
 * apoderados) cuando los responsables son los arrendatarios. Sin botones ni
 * enlaces a los formularios.
 */
export function pscInformativeCopyEmail(
  context: CaseEmailContext,
  input: NoticeEmailInput,
): EmailContent {
  return informativeCopyEmail(context, {
    recipientName: input.recipientName,
    notifiedDocument: pscNotifiedDocument(input),
    issuedOn: formatLongDate(input.document.issuedOn),
    values: input.values,
  });
}

interface InformativeCopyParts {
  recipientName: string;
  notifiedDocument: string;
  /** [FECHA DOCUMENTO]; `null` en un aviso sin acto. */
  issuedOn: string | null;
  values: TemplateValues;
  /** Incluye [ENLACE CONSULTA EXPEDIENTE] (no en la conciliación). */
  caseStatusLink?: boolean;
}

function informativeCopyEmail(
  context: CaseEmailContext,
  {
    recipientName,
    notifiedDocument,
    issuedOn,
    values,
    caseStatusLink = true,
  }: InformativeCopyParts,
): EmailContent {
  const v = resolveTemplateVariables(
    ['respondentNames', 'respondentCapacity', 'conduct'],
    values,
  );
  return {
    subject: `COPIA INFORMATIVA – ${notifiedDocument} – ${context.unitLocation} – Expediente ${context.processCode}`,
    title: notifiedDocument,
    blocks: [
      paragraph(`Estimado(a) ${recipientName}:`),
      paragraph(
        `La Administración del ${context.tenantName} le informa, como propietario de la unidad privada ${context.unitLocation}, que en el proceso sancionatorio de convivencia que se adelanta con ${v.respondentNames} (${v.respondentCapacity}), residente actual de la unidad, se notificó el siguiente documento:`,
      ),
      field('Documento', notifiedDocument),
      field('Expediente', context.processCode),
      ...(issuedOn ? [field('Fecha de emisión', issuedOn)] : []),
      field('Conducta', v.conduct),
      paragraph(
        'Esta es una copia informativa: la sanción por convivencia recae sobre quien reside en la unidad, y las actuaciones del proceso (descargos y recursos) le corresponden a esa persona. Usted no necesita realizar ninguna acción.',
      ),
      ...(caseStatusLink
        ? [
            link(
              'Puede consultar el estado del expediente en el siguiente enlace:',
              context.caseStatusUrl,
            ),
          ]
        : []),
      paragraph(CONTACT_NOTE),
      paragraph('Este es un mensaje automático. Por favor, no lo ignore.'),
    ],
  };
}

/**
 * Copia informativa de un acto de la conciliación (el auto de cierre por
 * acuerdo) a los propietarios cuando los responsables son los arrendatarios:
 * sin enlace de consulta, que aún no existe.
 */
export function pscConciliationCopyEmail(
  context: CaseEmailContext,
  input: NoticeEmailInput,
): EmailContent {
  return informativeCopyEmail(context, {
    recipientName: input.recipientName,
    notifiedDocument: pscNotifiedDocument(input),
    issuedOn: formatLongDate(input.document.issuedOn),
    values: input.values,
    caseStatusLink: false,
  });
}

/** Correos de los actos del flujo PSC. */
export const PSC_NOTICE_EMAILS: CaseNoticeEmails = {
  formalNotice: pscActNotification,
  sanctionRemittance: pscSanctionRemittanceEmail,
  defenseReminder: (context, { recipientName, values }: ReminderEmailInput) =>
    pscNotificationEmail(context, {
      recipientName,
      use: PscNoticeUse.DefenseReminder,
      values,
    }),
  informativeCopy: (context, input) => {
    const use = pscNoticeUseOf(input.document.kind);
    if (use && !PSC_NOTICE_USES[use].informativeCopy) return null;
    return pscInformativeCopyEmail(context, input);
  },
  measureApplication: {
    notice: (context, { recipientName, values }) =>
      pscNotificationEmail(context, {
        recipientName,
        use: PscNoticeUse.MeasureApplication,
        values,
      }),
    informativeCopy: (context, { recipientName, values }) =>
      informativeCopyEmail(context, {
        recipientName,
        notifiedDocument:
          PSC_NOTICE_USES[PscNoticeUse.MeasureApplication].notifiedDocument,
        issuedOn: null,
        values,
      }),
  },
};
