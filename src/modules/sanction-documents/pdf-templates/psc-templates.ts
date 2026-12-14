import { SanctionDocumentKind } from '../../sanction-cases/entities/sanction-document.entity';
import { CLOSURE_TEMPLATES } from './closure-templates';
import {
  defineTemplate,
  DocumentSigner,
  fields,
  heading,
  type SanctionTemplateSet,
  signature,
  text,
} from './pdf-template';

const COUNCIL_SIGNATURE = (tenantName: string) =>
  signature('Atentamente,', 'CONSEJO DE ADMINISTRACIÓN', tenantName);

/** Los documentos de la conciliación los firma el Comité de Convivencia. */
const COMMITTEE_SIGNATURE = (tenantName: string) =>
  signature('Atentamente,', 'COMITÉ DE CONVIVENCIA', tenantName);

/** Encabezado de las resoluciones PSC: número, expediente, unidad y persona. */
const resolutionHeader = (
  values: {
    tenantName: string;
    resolutionNumber: string;
    processCode: string;
    issuedOn: string;
    unitLocation: string;
    respondentNames: string;
    respondentCapacity: string;
    councilAuthorityBasis: string;
  },
  header: {
    title: string;
    subject: 'SANCIONADO' | 'INVESTIGADO';
    articles: string;
  },
) => [
  text(values.tenantName, true),
  text(`${header.title} ${values.resolutionNumber}`, true),
  fields(
    ['EXPEDIENTE No', values.processCode],
    ['FECHA DE EXPEDICIÓN', values.issuedOn],
    ['UNIDAD PRIVADA', values.unitLocation],
    [
      header.subject,
      `${values.respondentNames} (${values.respondentCapacity})`,
    ],
  ),
  text(
    `EL CONSEJO DE ADMINISTRACIÓN DEL ${values.tenantName.toUpperCase()}, en ejercicio de las facultades legales (Ley 675 de 2001, ${header.articles}) y de la facultad sancionatoria que le confiere ${values.councilAuthorityBasis}, y`,
  ),
  heading('CONSIDERANDO:'),
];

/** Considerando de los hechos con modo, tiempo y lugar (CA-13). */
const factsRecital = (
  values: {
    occurredOn: string;
    occurredTime: string;
    occurredPlace: string;
    offenderCapacity: string;
    unitLocation: string;
    reason: string;
  },
  verb: 'se presentó' | 'se reportó',
) =>
  text(
    `1. LOS HECHOS: Que el día ${values.occurredOn}, ${values.occurredTime}, en ${values.occurredPlace}, ${verb} la siguiente situación, atribuida a ${values.offenderCapacity} de la unidad privada ${values.unitLocation}: ${values.reason}`,
  );

const dueProcessRecital = (
  number: number,
  values: { summonsNotifiedOn: string; defenseTermDays: string },
  informed: string,
) =>
  text(
    `${number}. EL DEBIDO PROCESO: Que mediante la citación a descargos notificada el ${values.summonsNotifiedOn}, se le informaron al investigado ${informed}, y se le otorgó el término de ${values.defenseTermDays} para ejercer su derecho a la defensa y contradicción, conforme al artículo 29 de la Constitución Política.`,
  );

const councilMinutesRecital = (
  number: number,
  values: { councilMinutesNumber: string; councilSessionDate: string },
  studied: string,
  decided: string,
) =>
  text(
    `${number}. DECISIÓN DEL CONSEJO DE ADMINISTRACIÓN Y CONSTANCIA EN ACTA: Que el Consejo de Administración estudió ${studied} y el marco normativo aplicable, y decidió ${decided}. Esta decisión quedó consignada en el Acta de Consejo de Administración No. ${values.councilMinutesNumber}, correspondiente a la sesión celebrada el día ${values.councilSessionDate}, en la cual consta la deliberación y determinación adoptada por dicho órgano.`,
  );

const SANCTION_RESOLUTION_VARIABLES = [
  'tenantName',
  'tenantCity',
  'resolutionNumber',
  'processCode',
  'issuedOn',
  'unitLocation',
  'respondentNames',
  'respondentCapacity',
  'councilAuthorityBasis',
  'occurredOn',
  'occurredTime',
  'occurredPlace',
  'offenderCapacity',
  'reason',
  'evidenceList',
  'summonsNotifiedOn',
  'defenseTermDays',
  'councilConcept',
  'conduct',
  'infringedRule',
  'precedentsSummary',
  'appliedModifiers',
  'sanctionBasis',
  'sanctionDescription',
  'councilMinutesNumber',
  'councilSessionDate',
  'enforcementOrder',
  'appealDeadline',
  'judicialDeadline',
] as const;

type SanctionResolutionValues = Record<
  (typeof SANCTION_RESOLUTION_VARIABLES)[number],
  string
>;

/**
 * Resolución de sanción PSC (formato FR-PS-05): con descargos (opción A,
 * «apelada») o sin ellos (opción B); solo cambia el considerando 4.
 */
const sanctionResolutionBlocks = (
  values: SanctionResolutionValues,
  defenseRecital: string,
  studied: string,
) => [
  ...resolutionHeader(values, {
    title: 'RESOLUCIÓN DE SANCIÓN',
    subject: 'SANCIONADO',
    articles: 'arts. 59, 60 y 62',
  }),
  factsRecital(values, 'se presentó'),
  text('2. LAS PRUEBAS: Que en el expediente obran las siguientes pruebas:'),
  text(values.evidenceList),
  dueProcessRecital(
    3,
    values,
    'los hechos, la conducta, las pruebas y la sanción aplicable',
  ),
  text(defenseRecital),
  text(
    `5. LA TIPICIDAD: Que la conducta probada corresponde a ${values.conduct}, tipificada en ${values.infringedRule}.`,
  ),
  text(
    `6. LA GRADUACIÓN DE LA SANCIÓN: ${values.precedentsSummary} ${values.appliedModifiers} De conformidad con ${values.sanctionBasis}, la conducta conlleva ${values.sanctionDescription}.`,
  ),
  councilMinutesRecital(
    7,
    values,
    studied,
    'imponer la sanción correspondiente',
  ),
  heading('RESUELVE:'),
  text(
    `ARTÍCULO PRIMERO: IMPONER a ${values.respondentNames}, ${values.respondentCapacity} de la unidad privada ${values.unitLocation}, ${values.sanctionDescription}, por la conducta ${values.conduct}.`,
  ),
  text(`ARTÍCULO SEGUNDO: EJECUCIÓN. ${values.enforcementOrder}`),
  text(
    'ARTÍCULO TERCERO: RECURSOS. El sancionado podrá ejercer los siguientes mecanismos de defensa:',
  ),
  text(
    `a. Recurso interno ante el Consejo de Administración: podrá presentar recurso de reposición o solicitud de reconsideración ante el Consejo de Administración hasta el ${values.appealDeadline}, a través del formulario electrónico cuyo enlace se encuentra en el cuerpo del correo electrónico mediante el cual se remite esta comunicación o, si no puede usarlo, radicando su escrito en físico en la oficina de administración dentro del mismo plazo.`,
  ),
  text(
    `b. Impugnación judicial: ante un Juez Civil, antes del ${values.judicialDeadline}, conforme al artículo 62 de la Ley 675 de 2001.`,
  ),
  text(
    'ARTÍCULO CUARTO: VIGENCIA. La presente resolución rige a partir de la fecha de su notificación y quedará en firme si, vencido el término de impugnación judicial, esta no se ha interpuesto.',
  ),
  text('COMUNÍQUESE, NOTIFÍQUESE Y CÚMPLASE.', true),
  text(`Dado en ${values.tenantCity}, el ${values.issuedOn}.`),
  ...COUNCIL_SIGNATURE(values.tenantName),
];

const APPEAL_DECISION_VARIABLES = [
  'tenantName',
  'processCode',
  'issuedOn',
  'respondentNames',
  'respondentCapacity',
  'unitLocation',
  'resolutionNumber',
  'resolutionIssuedOn',
  'sanctionDescription',
  'conduct',
  'infringedRule',
  'appealFiledOn',
  'appealStatement',
  'councilSessionDate',
  'councilMinutesNumber',
  'councilConcept',
] as const;

type AppealDecisionValues = Record<
  (typeof APPEAL_DECISION_VARIABLES)[number],
  string
>;

/** Decisión del recurso de reposición PSC (formato FR-PS-06): antecedentes y consideraciones. */
const appealDecisionBlocks = (
  values: AppealDecisionValues,
  finding: string,
) => [
  text(values.tenantName, true),
  fields(
    ['EXPEDIENTE No', values.processCode],
    ['FECHA DE RESPUESTA', values.issuedOn],
    ['PARA', `${values.respondentNames} (${values.respondentCapacity})`],
    ['UNIDAD PRIVADA', values.unitLocation],
    [
      'REF',
      `Respuesta al recurso de reposición interpuesto contra la Resolución No. ${values.resolutionNumber}.`,
    ],
  ),
  heading('1. ANTECEDENTES'),
  text(
    `Que mediante la Resolución de Sanción No. ${values.resolutionNumber} de fecha ${values.resolutionIssuedOn}, el Consejo de Administración impuso al recurrente ${values.sanctionDescription}, por la conducta ${values.conduct}, tipificada en ${values.infringedRule}. El día ${values.appealFiledOn}, el recurrente presentó por escrito una solicitud de reconsideración (recurso de reposición) fundamentada en:`,
  ),
  text(values.appealStatement),
  heading('2. CONSIDERACIONES DEL CONSEJO'),
  text(
    `El Consejo de Administración, en sesión del día ${values.councilSessionDate}, cuya constancia obra en el Acta No. ${values.councilMinutesNumber}, analizó los argumentos y las pruebas aportadas por el recurrente y encontró que ${finding}:`,
  ),
  text(values.councilConcept),
  heading('3. DECISIÓN (RESUELVE)'),
];

/** Plantillas del flujo PSC (más los autos de cierre comunes). */
export const PSC_TEMPLATES: SanctionTemplateSet = {
  ...CLOSURE_TEMPLATES,

  /** AUTO DE APERTURA PSC (formato FR-PS-11): calificación provisional, sin valor en pesos. */
  [SanctionDocumentKind.PscOpeningOrder]: defineTemplate({
    kind: SanctionDocumentKind.PscOpeningOrder,
    title: 'Auto de apertura de investigación sancionatoria',
    variables: [
      'tenantName',
      'processCode',
      'issuedOn',
      'unitLocation',
      'respondentNames',
      'respondentCapacity',
      'councilAuthorityBasis',
      'reportSource',
      'occurredOn',
      'occurredTime',
      'occurredPlace',
      'offenderCapacity',
      'reason',
      'evidenceList',
      'conduct',
      'infringedRule',
      'appliedModifiers',
      'precedentsSummary',
      'nextStep',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      fields(
        ['EXPEDIENTE No', values.processCode],
        ['FECHA DE DECISIÓN', values.issuedOn],
        ['UNIDAD PRIVADA', values.unitLocation],
        [
          'INVESTIGADO',
          `${values.respondentNames} (${values.respondentCapacity})`,
        ],
      ),
      text(
        `El Consejo de Administración del ${values.tenantName}, en ejercicio de la facultad sancionatoria que le confiere ${values.councilAuthorityBasis}, dicta el presente auto:`,
      ),
      heading('1. ANTECEDENTES (LA NOTICIA DE LA FALTA)'),
      text(
        `El Consejo de Administración ha tenido conocimiento, por reporte de ${values.reportSource}, de la presunta comisión de una falta a las normas de convivencia ocurrida el día ${values.occurredOn}, ${values.occurredTime}, en ${values.occurredPlace}, atribuida a ${values.offenderCapacity} de la unidad privada ${values.unitLocation}, consistente en:`,
      ),
      text(values.reason),
      heading('2. RELACIÓN DE PRUEBAS PRELIMINARES'),
      text(
        'Tras la revisión inicial, el Consejo constata la existencia de los siguientes elementos probatorios que ameritan el inicio del proceso:',
      ),
      text(values.evidenceList),
      heading('3. CALIFICACIÓN PROVISIONAL DE LA FALTA'),
      text(
        `De acuerdo con los hechos narrados, la conducta podría constituir la infracción ${values.conduct}, tipificada en ${values.infringedRule}.`,
      ),
      text(values.appliedModifiers),
      text(values.precedentsSummary),
      heading('4. DECISIÓN (AUTO DE TRÁMITE)'),
      text(
        'En virtud de lo anterior y para garantizar el debido proceso (artículo 29 de la Constitución Política), este Consejo de Administración',
      ),
      text('RESUELVE:', true),
      text(
        `1. ABRIR INVESTIGACIÓN FORMAL respecto de ${values.respondentNames}, ${values.respondentCapacity} de la unidad privada ${values.unitLocation}.`,
      ),
      text(`2. ${values.nextStep}`),
      text(
        '3. COMUNICAR a la Administración para que proceda con la notificación oficial de esta decisión.',
      ),
      ...signature(
        'Atentamente,',
        'CONSEJO DE ADMINISTRACIÓN',
        values.tenantName,
      ),
    ],
  }),
  /**
   * FORMATO-CITACION DESCARGOS PSC (formato FR-PS-02): hechos con modo, tiempo
   * y lugar, pruebas, conducta y sanción que podría imponerse. Sirve para la
   * multa y para la medida no pecuniaria ([DESCRIPCION SANCION]).
   */
  [SanctionDocumentKind.Summons]: defineTemplate({
    kind: SanctionDocumentKind.Summons,
    title: 'Citación a descargos — proceso sancionatorio de convivencia',
    variables: [
      'tenantName',
      'processCode',
      'issuedOn',
      'unitLocation',
      'respondentNames',
      'respondentCapacity',
      'reportSource',
      'occurredOn',
      'occurredTime',
      'occurredPlace',
      'offenderCapacity',
      'reason',
      'evidenceList',
      'conduct',
      'infringedRule',
      'appliedModifiers',
      'precedentsSummary',
      'sanctionBasis',
      'sanctionDescription',
      'defenseTermDays',
      'defenseDeadline',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      fields(
        ['EXPEDIENTE No', values.processCode],
        ['FECHA DE EMISIÓN', values.issuedOn],
        ['PARA', `${values.respondentNames} (${values.respondentCapacity})`],
        ['UNIDAD PRIVADA', values.unitLocation],
        [
          'ASUNTO',
          'Formulación de cargos y citación a descargos por presunto incumplimiento de las normas de convivencia.',
        ],
      ),
      heading('1. RELACIÓN DE LOS HECHOS'),
      text(
        `La Administración y el Consejo de Administración del ${values.tenantName} han tenido conocimiento, por reporte de ${values.reportSource}, de un presunto incumplimiento de las normas de propiedad horizontal ocurrido el día ${values.occurredOn}, ${values.occurredTime}, en ${values.occurredPlace}, atribuido a ${values.offenderCapacity} de la unidad privada ${values.unitLocation}, consistente en:`,
      ),
      text(values.reason),
      heading('2. PRUEBAS QUE OBRAN EN EL EXPEDIENTE'),
      text(values.evidenceList),
      text(
        'Las pruebas están a su disposición en el enlace de consulta del expediente incluido en el correo electrónico con el que se remite esta comunicación.',
      ),
      heading('3. CONDUCTA Y FUNDAMENTO NORMATIVO'),
      text(
        `Los hechos descritos podrían configurar la conducta ${values.conduct}, tipificada en ${values.infringedRule}, en concordancia con los artículos 59 y 60 de la Ley 675 de 2001.`,
      ),
      text(values.appliedModifiers),
      heading('4. SANCIÓN QUE PODRÍA IMPONERSE'),
      text(values.precedentsSummary),
      text(
        `De conformidad con ${values.sanctionBasis}, de probarse los hechos, la conducta conlleva la imposición de ${values.sanctionDescription}.`,
      ),
      heading('5. DERECHO A LA DEFENSA Y TÉRMINO PARA PRESENTAR DESCARGOS'),
      text(
        'En virtud del artículo 29 de la Constitución Política (debido proceso), usted tiene derecho a explicar lo sucedido, a controvertir las pruebas que obran en el expediente y a aportar las que considere necesarias para su defensa.',
      ),
      text(
        `Para tal fin, cuenta con un término de ${values.defenseTermDays}, contados a partir del día hábil siguiente al envío de esta comunicación, es decir, hasta el ${values.defenseDeadline}.`,
      ),
      heading('6. CANAL DE RECEPCIÓN'),
      text(
        'Sus descargos y pruebas deben enviarse a través del formulario electrónico cuyo enlace se encuentra en el cuerpo del correo electrónico mediante el cual se remite esta comunicación. Si no puede usar el formulario, puede radicar su escrito en físico en la oficina de administración dentro del mismo plazo; la Administración lo incorporará al expediente con la fecha de radicación.',
      ),
      heading('7. ADVERTENCIA'),
      text(
        `Si hasta el ${values.defenseDeadline} no se ha recibido respuesta de su parte, el Consejo de Administración evaluará la situación y adoptará una decisión definitiva con base en las pruebas que obran en el expediente, la cual podría derivar en la imposición de la sanción descrita en el numeral 4.`,
      ),
      ...signature(
        'Atentamente,',
        'ADMINISTRACIÓN / CONSEJO DE ADMINISTRACIÓN',
        values.tenantName,
      ),
    ],
  }),
  /** RESOLUCIÓN DE SANCIÓN PSC APELADA: el investigado presentó descargos. */
  [SanctionDocumentKind.SanctionResolutionWithDefense]: defineTemplate({
    kind: SanctionDocumentKind.SanctionResolutionWithDefense,
    title: 'Resolución de sanción — proceso sancionatorio de convivencia',
    variables: [...SANCTION_RESOLUTION_VARIABLES, 'defenseStatement'],
    blocks: (values) =>
      sanctionResolutionBlocks(
        values,
        `4. VALORACIÓN DE LOS DESCARGOS: Que el investigado presentó los siguientes descargos: «${values.defenseStatement}». Sin embargo, tras analizarlos junto con las pruebas aportadas, el Consejo considera que no desvirtúan la ocurrencia de los hechos ni justifican la conducta, por las siguientes razones: ${values.councilConcept}`,
        'los hechos, los descargos presentados, las pruebas aportadas',
      ),
  }),

  /** RESOLUCIÓN DE SANCIÓN PSC NO APELADA: sin descargos, también motivada (CA-15). */
  [SanctionDocumentKind.SanctionResolutionWithoutDefense]: defineTemplate({
    kind: SanctionDocumentKind.SanctionResolutionWithoutDefense,
    title: 'Resolución de sanción — proceso sancionatorio de convivencia',
    variables: [...SANCTION_RESOLUTION_VARIABLES, 'defenseDeadline'],
    blocks: (values) =>
      sanctionResolutionBlocks(
        values,
        `4. AUSENCIA DE DESCARGOS: Que vencido el término, el ${values.defenseDeadline}, el investigado NO presentó descargos ni justificación alguna, por lo cual el Consejo valoró los hechos con base en las pruebas que obran en el expediente y concluyó lo siguiente: ${values.councilConcept}`,
        'los hechos, las pruebas que obran en el expediente',
      ),
  }),

  /** RESOLUCION NO SANCION PSC: con descargos o sin ellos (falta de mérito). */
  [SanctionDocumentKind.NoSanctionResolution]: defineTemplate({
    kind: SanctionDocumentKind.NoSanctionResolution,
    title: 'Resolución de no imposición de sanción — convivencia',
    variables: [
      'tenantName',
      'tenantCity',
      'resolutionNumber',
      'processCode',
      'issuedOn',
      'unitLocation',
      'respondentNames',
      'respondentCapacity',
      'councilAuthorityBasis',
      'occurredOn',
      'occurredTime',
      'occurredPlace',
      'offenderCapacity',
      'reason',
      'summonsNotifiedOn',
      'conduct',
      'infringedRule',
      'defenseTermDays',
      'defenseSummary',
      'councilConcept',
      'councilMinutesNumber',
      'councilSessionDate',
      'sanctionDescription',
    ],
    blocks: (values) => [
      ...resolutionHeader(values, {
        title: 'RESOLUCIÓN',
        subject: 'INVESTIGADO',
        articles: 'arts. 59 y 60',
      }),
      factsRecital(values, 'se reportó'),
      dueProcessRecital(
        2,
        values,
        `los hechos, la conducta ${values.conduct}, tipificada en ${values.infringedRule}, las pruebas y la sanción aplicable`,
      ),
      text(
        `3. VALORACIÓN: ${values.defenseSummary} Tras analizar los hechos y las pruebas que obran en el expediente, el Consejo concluye que no procede la imposición de la sanción, por las siguientes razones: ${values.councilConcept}`,
      ),
      councilMinutesRecital(
        4,
        values,
        'los hechos, las pruebas',
        'no imponer la sanción',
      ),
      heading('RESUELVE:'),
      text(
        `ARTÍCULO PRIMERO: NO IMPONER a ${values.respondentNames}, ${values.respondentCapacity} de la unidad privada ${values.unitLocation}, la sanción prevista para la conducta ${values.conduct}, consistente en ${values.sanctionDescription}.`,
      ),
      text(
        'ARTÍCULO SEGUNDO: ARCHIVO. Ordenar el cierre y archivo del expediente y eliminar cualquier anotación preventiva en el sistema de administración que impida el libre ejercicio de los derechos del investigado o del copropietario. Este expediente no se tendrá en cuenta como antecedente.',
      ),
      text('COMUNÍQUESE, NOTIFÍQUESE Y CÚMPLASE.', true),
      text(`Dado en ${values.tenantCity}, el ${values.issuedOn}.`),
      ...COUNCIL_SIGNATURE(values.tenantName),
    ],
  }),

  /** DECISION RECURSO REPOSICION NO ARG PSC: confirma la sanción. */
  [SanctionDocumentKind.AppealDismissed]: defineTemplate({
    kind: SanctionDocumentKind.AppealDismissed,
    title: 'Decisión del recurso de reposición — convivencia',
    variables: [
      ...APPEAL_DECISION_VARIABLES,
      'enforcementOrder',
      'judicialDeadline',
    ],
    blocks: (values) => [
      ...appealDecisionBlocks(
        values,
        'los motivos expuestos no desvirtúan la ocurrencia de la falta ni la validez de las pruebas que obran en el expediente',
      ),
      text(
        `ARTÍCULO PRIMERO: CONFIRMAR en todas sus partes la sanción impuesta mediante la Resolución No. ${values.resolutionNumber}.`,
      ),
      text(`ARTÍCULO SEGUNDO: EJECUCIÓN. ${values.enforcementOrder}`),
      text(
        `ARTÍCULO TERCERO: AGOTAMIENTO DE LA VÍA INTERNA. Se informa al interesado que con la presente decisión se da por terminada la etapa de reclamación ante los órganos de administración del ${values.tenantName}.`,
      ),
      text(
        `ARTÍCULO CUARTO: RECURSOS JUDICIALES. Se reitera que, de persistir la inconformidad, el sancionado podrá acudir ante la justicia ordinaria mediante el recurso de impugnación ante un Juez Civil, antes del ${values.judicialDeadline}, según lo previsto en el artículo 62 de la Ley 675 de 2001. La presente decisión no modifica ese término.`,
      ),
      text('COMUNÍQUESE Y CÚMPLASE.', true),
      ...signature('CONSEJO DE ADMINISTRACIÓN', values.tenantName),
    ],
  }),

  /** DECISION RECURSO REPOSICION HECHO PROBADO PSC: revoca la sanción. */
  [SanctionDocumentKind.AppealGranted]: defineTemplate({
    kind: SanctionDocumentKind.AppealGranted,
    title: 'Decisión del recurso de reposición — convivencia',
    variables: APPEAL_DECISION_VARIABLES,
    blocks: (values) => [
      ...appealDecisionBlocks(
        values,
        'estas justifican la conducta o demuestran un error en el reporte inicial',
      ),
      text(
        `ARTÍCULO PRIMERO: REVOCAR en todas sus partes la sanción impuesta mediante la Resolución No. ${values.resolutionNumber}.`,
      ),
      text(
        'ARTÍCULO SEGUNDO: ARCHIVO. Ordenar a la Administración el cierre y archivo del expediente sancionatorio y eliminar cualquier anotación preventiva en el sistema de administración que impida el libre ejercicio de los derechos del recurrente o del copropietario. Este expediente no se tendrá en cuenta como antecedente.',
      ),
      text('COMUNÍQUESE Y CÚMPLASE.', true),
      ...signature('CONSEJO DE ADMINISTRACIÓN', values.tenantName),
    ],
  }),

  /** ORDEN DE CARGUE CONTABLE PSC: la multa se carga a la unidad, identificando al sancionado. */
  [SanctionDocumentKind.AccountingOrder]: defineTemplate({
    kind: SanctionDocumentKind.AccountingOrder,
    title: 'Orden de cargue contable — convivencia',
    variables: [
      'tenantName',
      'issuedOn',
      'processCode',
      'resolutionNumber',
      'unitLocation',
      'respondentNames',
      'respondentCapacity',
      'ownerNames',
      'conduct',
      'sanctionAmount',
      'sanctionAmountInWords',
      'sanctionEquivalence',
      'accountingChargeOn',
      'appealOutcome',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      fields(
        ['FECHA DE SOLICITUD', values.issuedOn],
        ['EXPEDIENTE JURÍDICO No', values.processCode],
        ['RESOLUCIÓN DE SANCIÓN No', values.resolutionNumber],
      ),
      heading('1. IDENTIFICACIÓN DEL INMUEBLE'),
      fields(
        ['UNIDAD PRIVADA', values.unitLocation],
        [
          'SANCIONADO',
          `${values.respondentNames} (${values.respondentCapacity})`,
        ],
        ['PROPIETARIO', values.ownerNames],
      ),
      heading('2. DETALLES DE LA SANCIÓN PECUNIARIA'),
      text(
        'De conformidad con la Resolución de Sanción debidamente notificada y en firme, se autoriza el cargue de los siguientes valores en el estado de cuenta de la unidad, identificando al sancionado:',
      ),
      fields(
        [
          'CONCEPTO',
          `Multa por ${values.conduct} — Proceso Sancionatorio de Convivencia`,
        ],
        ['VALOR EN PESOS', values.sanctionAmount],
        ['VALOR EN LETRAS', values.sanctionAmountInWords],
        ['EQUIVALENCIA', values.sanctionEquivalence],
        ['FECHA DE APLICACIÓN', values.accountingChargeOn],
      ),
      heading('3. ESTADO DEL PROCESO'),
      text('El Consejo de Administración certifica que:'),
      {
        type: 'list',
        items: [
          'Se agotó el término de descargos y la resolución fue notificada respetando el debido proceso.',
          values.appealOutcome,
        ],
      },
      heading('4. INSTRUCCIÓN AL ÁREA CONTABLE'),
      text(
        'Se solicita al Administrador y al Contador de la copropiedad proceder con el registro de esta obligación en la cuenta auxiliar de «Multas y Sanciones» del inmueble referido. Este valor afectará la expedición del certificado de Paz y Salvo hasta que sea cancelado en su totalidad.',
      ),
    ],
  }),

  /** AUTO DE CIERRE CUMPLIMIENTO MEDIDA: sanción no pecuniaria cumplida (paso 5.7). */
  [SanctionDocumentKind.ClosureMeasureFulfilled]: defineTemplate({
    kind: SanctionDocumentKind.ClosureMeasureFulfilled,
    title: 'Auto de cierre por cumplimiento de la medida',
    variables: [
      'tenantName',
      'processCode',
      'issuedOn',
      'unitLocation',
      'respondentNames',
      'respondentCapacity',
      'resolutionNumber',
      'resolutionIssuedOn',
      'nonPecuniaryMeasure',
      'measureFulfillment',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      fields(
        ['EXPEDIENTE No', values.processCode],
        ['FECHA DE CIERRE', values.issuedOn],
        ['UNIDAD PRIVADA', values.unitLocation],
        [
          'SANCIONADO',
          `${values.respondentNames} (${values.respondentCapacity})`,
        ],
      ),
      heading('1. MOTIVO DEL CIERRE'),
      text(
        'El Consejo de Administración, en uso de sus facultades, ordena el cierre definitivo y archivo del presente expediente por la siguiente razón:',
      ),
      text(
        `CUMPLIMIENTO DE LA MEDIDA: La sanción no pecuniaria impuesta mediante la Resolución No. ${values.resolutionNumber} de fecha ${values.resolutionIssuedOn}, consistente en ${values.nonPecuniaryMeasure}, ${values.measureFulfillment}.`,
      ),
      heading('2. CONSIDERACIONES FINALES'),
      text(
        'Que, una vez analizado el estado actual del proceso, se constata que se ha garantizado el Debido Proceso, que la medida se cumplió y que no existen actuaciones pendientes por surtir ante este Consejo de Administración o la Asamblea General.',
      ),
      heading('3. ÓRDENES ADMINISTRATIVAS'),
      {
        type: 'list',
        items: [
          'RESTABLECER el libre ejercicio de los derechos que hubieran sido restringidos por la medida, si los hubo.',
          'ELIMINAR cualquier anotación preventiva en el sistema de administración relacionada con la medida.',
          'CONSERVAR el expediente como antecedente en firme, conforme a la regla de reincidencia de la conducta.',
        ],
      },
      ...COUNCIL_SIGNATURE(values.tenantName),
    ],
  }),
  /**
   * INVITACION CONCILIACION COMITE (formato FR-PS-12): audiencia de
   * conciliación previa (Ley 675, art. 58), sin el valor de la multa.
   */
  [SanctionDocumentKind.ConciliationInvitation]: defineTemplate({
    kind: SanctionDocumentKind.ConciliationInvitation,
    title: 'Invitación a audiencia de conciliación',
    signer: DocumentSigner.Committee,
    variables: [
      'tenantName',
      'processCode',
      'issuedOn',
      'conciliationParties',
      'unitLocation',
      'occurredOn',
      'occurredTime',
      'occurredPlace',
      'reason',
      'conduct',
      'infringedRule',
      'conciliationBasis',
      'conciliationHearingDate',
      'conciliationHearingTime',
      'conciliationHearingPlace',
      'conciliationDeadline',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      text(
        'INVITACIÓN A AUDIENCIA DE CONCILIACIÓN — COMITÉ DE CONVIVENCIA',
        true,
      ),
      fields(
        ['EXPEDIENTE No', values.processCode],
        ['FECHA DE CITACIÓN', values.issuedOn],
        ['PARA', values.conciliationParties],
        ['UNIDAD PRIVADA', values.unitLocation],
      ),
      heading('1. MOTIVO DE LA INVITACIÓN'),
      text(
        `El Comité de Convivencia del ${values.tenantName} ha recibido el reporte de la siguiente situación, ocurrida el día ${values.occurredOn}, ${values.occurredTime}, en ${values.occurredPlace}:`,
      ),
      text(values.reason),
      text(
        `El Consejo de Administración calificó provisionalmente estos hechos como la conducta ${values.conduct}, tipificada en ${values.infringedRule}.`,
      ),
      text(
        `De conformidad con el artículo 58 de la Ley 675 de 2001 y con ${values.conciliationBasis}, antes de continuar con el proceso sancionatorio se les invita a una diligencia de conciliación, con el fin de llegar a un acuerdo amistoso que ponga fin a la controversia.`,
      ),
      heading('2. FECHA, HORA Y LUGAR'),
      {
        type: 'list',
        items: [
          `Fecha: ${values.conciliationHearingDate}`,
          `Hora: ${values.conciliationHearingTime} (se solicita puntualidad)`,
          `Lugar: ${values.conciliationHearingPlace}`,
        ],
      },
      heading('3. PROCEDIMIENTO Y REGLAS'),
      {
        type: 'list',
        ordered: true,
        items: [
          'Participación: la asistencia es voluntaria, pero altamente recomendada para evitar que el caso continúe en el proceso sancionatorio ante el Consejo de Administración.',
          'Mediación: los miembros del Comité de Convivencia actúan como facilitadores, no como jueces. Su función es proponer fórmulas de arreglo.',
          'Confidencialidad: lo expresado en la audiencia tiene carácter reservado y no podrá usarse como prueba en el proceso sancionatorio ni en procesos judiciales, salvo el acta final de la audiencia.',
        ],
      },
      heading('4. ADVERTENCIA'),
      text(
        `Si el investigado no asiste sin justificación, si tras la audiencia no se logra un acuerdo o si al ${values.conciliationDeadline} no se ha registrado el resultado de la conciliación, el caso continuará con el proceso sancionatorio ante el Consejo de Administración, que notificará la citación a descargos con la sanción aplicable.`,
      ),
      text('Si se logra un acuerdo, el expediente se cerrará sin sanción.'),
      heading('5. RENUNCIA A LA CONCILIACIÓN'),
      text(
        'La conciliación es voluntaria. Si el investigado prefiere no conciliar y continuar directamente con el proceso sancionatorio, puede renunciar a ella por escrito, con el enlace incluido en el correo de esta invitación o entregando un escrito firmado al Comité de Convivencia, antes de que se registre el resultado de la conciliación. La renuncia es definitiva para este expediente: el caso continuará con la citación a descargos y, si la audiencia ya estaba programada, se cancelará.',
      ),
      ...COMMITTEE_SIGNATURE(values.tenantName),
    ],
  }),

  /** AUTO DE CIERRE CONCILIACION: acuerdo en la audiencia; cierre sin sanción (paso 5.3.1). */
  [SanctionDocumentKind.ClosureConciliated]: defineTemplate({
    kind: SanctionDocumentKind.ClosureConciliated,
    title: 'Auto de cierre por acuerdo de conciliación',
    signer: DocumentSigner.Committee,
    variables: [
      'tenantName',
      'processCode',
      'issuedOn',
      'unitLocation',
      'conciliationHearingDate',
      'conciliationBasis',
      'conciliationParties',
      'occurredOn',
      'conciliationCommitments',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      fields(
        ['EXPEDIENTE No', values.processCode],
        ['FECHA DE CIERRE', values.issuedOn],
        ['UNIDAD PRIVADA', values.unitLocation],
      ),
      heading('1. MOTIVO DEL CIERRE'),
      text(
        'Se ordena el cierre definitivo y archivo del presente expediente por la siguiente razón:',
      ),
      text(
        `ACUERDO DE CONCILIACIÓN: En la audiencia celebrada el ${values.conciliationHearingDate} ante el Comité de Convivencia, convocada de conformidad con el artículo 58 de la Ley 675 de 2001 y con ${values.conciliationBasis}, las partes —${values.conciliationParties}— llegaron, libre y voluntariamente, a un acuerdo sobre los hechos ocurridos el ${values.occurredOn}.`,
      ),
      heading('2. COMPROMISOS ADQUIRIDOS'),
      text(values.conciliationCommitments),
      text('El acta de la audiencia obra en el expediente.'),
      heading('3. CONSIDERACIONES FINALES'),
      text(
        'Que, con el acuerdo logrado, se agota el objeto del proceso, se ha garantizado el Debido Proceso y no existen actuaciones pendientes por surtir ante el Consejo de Administración o la Asamblea General. Este expediente se cierra sin sanción y no se tendrá en cuenta como antecedente para la reincidencia.',
      ),
      heading('4. ADVERTENCIA'),
      text(
        'El incumplimiento de cualquiera de los compromisos aquí relacionados constituye un hecho nuevo, que podrá dar lugar a la apertura de un nuevo proceso sancionatorio ante el Consejo de Administración, sin necesidad de una nueva audiencia de conciliación.',
      ),
      ...COMMITTEE_SIGNATURE(values.tenantName),
    ],
  }),
};
