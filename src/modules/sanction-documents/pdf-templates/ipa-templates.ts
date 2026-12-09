import { SanctionDocumentKind } from '../../sanction-cases/entities/sanction-document.entity';
import { CLOSURE_TEMPLATES } from './closure-templates';
import {
  defineTemplate,
  fields,
  heading,
  type SanctionTemplateSet,
  signature,
  text,
} from './pdf-template';

const LEGAL_FACULTIES = (tenantName: string) =>
  `EL CONSEJO DE ADMINISTRACIÓN DEL ${tenantName.toUpperCase()}, en ejercicio de las facultades legales (Ley 675 de 2001, arts. 59 y 60) y las atribuciones conferidas en el Reglamento de Propiedad Horizontal, y`;

const COUNCIL_MINUTES = (
  values: {
    unitLocation: string;
    councilMinutesNumber: string;
    councilSessionDate: string;
  },
  decided: string,
) =>
  `4. DECISIÓN DEL CONSEJO DE ADMINISTRACIÓN Y CONSTANCIA EN ACTA: que el Consejo de Administración, en ejercicio de las competencias atribuidas por el Reglamento de Propiedad Horizontal, estudió los hechos, los descargos presentados, las pruebas aportadas y el marco normativo aplicable, y decidió ${decided} al propietario de la unidad privada ${values.unitLocation}. Esta decisión quedó consignada en el Acta de Consejo de Administración No. ${values.councilMinutesNumber}, correspondiente a la sesión celebrada el día ${values.councilSessionDate}, en la cual consta la deliberación y determinación adoptada por dicho órgano.`;

const DEFENSE_MECHANISMS = (values: {
  appealDeadline: string;
  judicialDeadline: string;
}) => [
  text(
    'ARTÍCULO TERCERO: el propietario podrá ejercer los siguientes mecanismos de defensa:',
    true,
  ),
  text(
    `a. Recurso interno ante el Consejo de Administración: el propietario podrá presentar recurso de reposición o solicitud de reconsideración ante el Consejo de Administración hasta el ${values.appealDeadline}. Su justificación y soportes deben ser enviados EXCLUSIVAMENTE a través del formulario electrónico cuyo enlace se encuentra en el cuerpo del correo electrónico mediante el cual se remite esta comunicación. No se recibirán documentos por otros medios.`,
  ),
  text(
    `b. Impugnación judicial: ante un Juez Civil, antes del ${values.judicialDeadline} si no presenta el recurso de reposición; si lo presenta, dentro del mes calendario siguiente a la notificación de la respuesta del Consejo de Administración, conforme al artículo 62 de la Ley 675 de 2001.`,
  ),
];

const CHARGE_ARTICLE = (accountingChargeOn: string) =>
  text(
    `ARTÍCULO SEGUNDO: CARGUE. Instruir a la Administración para que proceda con el cobro de dicho valor en el estado de cuenta del inmueble a partir del ${accountingChargeOn}. Si el propietario presenta recurso de reposición, el cargue procede al día hábil siguiente al vencimiento del mes calendario contado desde la notificación de la respuesta del Consejo de Administración, siempre que no se haya acudido ante el juez civil.`,
  );

const RESOLUTION_VARIABLES = [
  'tenantName',
  'tenantCity',
  'resolutionNumber',
  'issuedOn',
  'unitLocation',
  'assemblyDate',
  'reason',
  'summonsNotifiedOn',
  'defenseTermDays',
  'councilMinutesNumber',
  'councilSessionDate',
  'sanctionAmount',
  'sanctionEquivalence',
] as const;

const resolutionHeader = (values: {
  tenantName: string;
  resolutionNumber: string;
  issuedOn: string;
  unitLocation: string;
}) => [
  text(values.tenantName, true),
  fields(
    ['RESOLUCIÓN No', values.resolutionNumber],
    ['FECHA DE EXPEDICIÓN', values.issuedOn],
    ['UNIDAD PRIVADA', values.unitLocation],
  ),
  text(LEGAL_FACULTIES(values.tenantName)),
  heading('CONSIDERANDO:'),
];

const appealDecisionHeader = (values: {
  tenantName: string;
  processCode: string;
  issuedOn: string;
  ownerNames: string;
  unitLocation: string;
  resolutionNumber: string;
  resolutionIssuedOn: string;
  reason: string;
  appealFiledOn: string;
  appealStatement: string;
  councilSessionDate: string;
}) => [
  text(values.tenantName, true),
  fields(
    ['EXPEDIENTE No', values.processCode],
    ['FECHA DE RESPUESTA', values.issuedOn],
    ['PARA', values.ownerNames],
    ['UNIDAD PRIVADA', values.unitLocation],
    [
      'REF',
      `Respuesta al recurso de reposición interpuesto contra la Resolución No. ${values.resolutionNumber}.`,
    ],
  ),
  heading('1. ANTECEDENTES'),
  text(
    `Que mediante la Resolución de Sanción No. ${values.resolutionNumber} de fecha ${values.resolutionIssuedOn}, el Consejo de Administración impuso una sanción pecuniaria al inmueble mencionado por el incumplimiento de: ${values.reason}. El día ${values.appealFiledOn}, el residente presentó por escrito una solicitud de reconsideración (recurso de reposición) fundamentada en:`,
  ),
  text(values.appealStatement),
  heading('2. CONSIDERACIONES DEL CONSEJO'),
  text(
    `El Consejo de Administración, en sesión del día ${values.councilSessionDate}, procedió a analizar los argumentos y las pruebas aportadas por el recurrente, encontrando que:`,
  ),
];

const APPEAL_DECISION_VARIABLES = [
  'tenantName',
  'processCode',
  'issuedOn',
  'ownerNames',
  'unitLocation',
  'resolutionNumber',
  'resolutionIssuedOn',
  'reason',
  'appealFiledOn',
  'appealStatement',
  'councilSessionDate',
  'councilConcept',
] as const;

/** Plantillas del flujo IPA (más los autos de cierre comunes). */
export const IPA_TEMPLATES: SanctionTemplateSet = {
  ...CLOSURE_TEMPLATES,

  [SanctionDocumentKind.Summons]: defineTemplate({
    kind: SanctionDocumentKind.Summons,
    title: 'Citación a descargos',
    variables: [
      'tenantName',
      'processCode',
      'issuedOn',
      'unitLocation',
      'assemblyDate',
      'reason',
      'sanctionBasis',
      'sanctionAmount',
      'sanctionEquivalence',
      'defenseDeadline',
    ],
    blocks: (values) => [
      text(values.tenantName, true),
      fields(
        ['EXPEDIENTE No', values.processCode],
        ['FECHA DE EMISIÓN', values.issuedOn],
        ['UNIDAD PRIVADA', values.unitLocation],
        [
          'ASUNTO',
          'Requerimiento de justificación por incumplimiento en la participación a la Asamblea General.',
        ],
      ),
      heading('1. RELACIÓN DE LOS HECHOS'),
      text(
        `De acuerdo con los registros oficiales de asistencia y participación de la Asamblea General de Propietarios, celebrada el día ${values.assemblyDate}, se evidenció que su asistencia y/o participación en el desarrollo de la reunión no se ajustó a las condiciones y requisitos establecidos en el Reglamento de Propiedad Horizontal y/o en el Reglamento de la Asamblea, conforme a la siguiente situación identificada: ${values.reason}. Estos hechos podrían configurar un presunto incumplimiento de las obligaciones de participación establecidas en la normativa interna de la copropiedad.`,
      ),
      heading('2. FUNDAMENTO REGLAMENTARIO'),
      text(
        `La normativa interna del ${values.tenantName} establece la obligatoriedad de asistir y participar en las reuniones de la Asamblea General. De conformidad con ${values.sanctionBasis}, el incumplimiento de esta obligación conlleva la imposición de una sanción pecuniaria por valor de ${values.sanctionAmount}, suma equivalente a ${values.sanctionEquivalence}.`,
      ),
      heading('3. TÉRMINO PARA PRESENTAR JUSTIFICACIÓN (DESCARGOS)'),
      text(
        `En cumplimiento del debido proceso y lo estipulado en nuestro reglamento, usted cuenta hasta el ${values.defenseDeadline} para presentar su excusa debidamente soportada.`,
      ),
      text(
        'Nota: se consideran excusas válidas aquellas que demuestren fuerza mayor o caso fortuito (incapacidad médica de la EPS, certificación laboral de turno inamovible, calamidad doméstica comprobada, entre otros).',
      ),
      heading('4. CANAL DE RECEPCIÓN'),
      text(
        'Su justificación y soportes deben ser enviados EXCLUSIVAMENTE a través del formulario electrónico cuyo enlace se encuentra en el cuerpo del correo electrónico mediante el cual se remite esta comunicación. No se recibirán documentos por otros medios.',
      ),
      heading('5. ADVERTENCIA DE SANCIÓN'),
      text(
        `Si hasta el ${values.defenseDeadline} no se ha recibido comunicación de su parte, o si los soportes enviados no cumplen con los requisitos legales y reglamentarios, el Consejo de Administración procederá a la ratificación de la multa, la cual se verá reflejada en su estado de cuenta.`,
      ),
      ...signature(
        'Atentamente,',
        'ADMINISTRACIÓN / CONSEJO DE ADMINISTRACIÓN',
        values.tenantName,
      ),
    ],
  }),

  [SanctionDocumentKind.SanctionResolutionWithDefense]: defineTemplate({
    kind: SanctionDocumentKind.SanctionResolutionWithDefense,
    title: 'Resolución de sanción por inasistencia',
    variables: [
      ...RESOLUTION_VARIABLES,
      'defenseStatement',
      'councilConcept',
      'sanctionBasis',
      'accountingChargeOn',
      'appealDeadline',
      'judicialDeadline',
    ],
    blocks: (values) => [
      ...resolutionHeader(values),
      text(
        `1. EL HECHO: que el día ${values.assemblyDate} se llevó a cabo la Asamblea General de Propietarios, acto en el cual el propietario de la unidad ${values.unitLocation} incumplió en la participación de dicha Asamblea debido a que: ${values.reason}.`,
      ),
      text(
        `2. EL REQUERIMIENTO: que mediante la comunicación de fecha ${values.summonsNotifiedOn} se le otorgó al copropietario el término perentorio de ${values.defenseTermDays} para presentar su justificación o excusa debidamente soportada, según lo exige el reglamento interno.`,
      ),
      text(
        `3. VALORACIÓN DE EXCUSAS: que el propietario presentó la siguiente excusa: «${values.defenseStatement}», pero tras ser analizada por el Consejo, esta NO cumple con los requisitos de fuerza mayor o caso fortuito exigidos: ${values.councilConcept}`,
      ),
      text(COUNCIL_MINUTES(values, 'imponer la sanción correspondiente')),
      text(
        `5. LA SANCIÓN: que, de conformidad con ${values.sanctionBasis}, el incumplimiento en la participación no justificada a la Asamblea General conlleva una multa por valor de ${values.sanctionAmount}, suma equivalente a ${values.sanctionEquivalence}.`,
      ),
      heading('RESUELVE:'),
      text(
        `ARTÍCULO PRIMERO: IMPONER sanción pecuniaria por el incumplimiento en la participación a la Asamblea General al inmueble ${values.unitLocation} por valor de ${values.sanctionAmount}, suma equivalente a ${values.sanctionEquivalence}.`,
      ),
      CHARGE_ARTICLE(values.accountingChargeOn),
      ...DEFENSE_MECHANISMS(values),
      text('COMUNÍQUESE, NOTIFÍQUESE Y CÚMPLASE.', true),
      text(`Dado en ${values.tenantCity}, el ${values.issuedOn}.`),
      ...signature(
        'Atentamente,',
        'CONSEJO DE ADMINISTRACIÓN',
        values.tenantName,
      ),
    ],
  }),

  [SanctionDocumentKind.SanctionResolutionWithoutDefense]: defineTemplate({
    kind: SanctionDocumentKind.SanctionResolutionWithoutDefense,
    title: 'Resolución de sanción por inasistencia',
    variables: [
      ...RESOLUTION_VARIABLES,
      'sanctionBasis',
      'accountingChargeOn',
      'appealDeadline',
      'judicialDeadline',
    ],
    blocks: (values) => [
      ...resolutionHeader(values),
      text(
        `1. EL HECHO: que el día ${values.assemblyDate} se llevó a cabo la Asamblea General de Propietarios, acto en el cual el propietario de la unidad ${values.unitLocation} incumplió en la participación de dicha Asamblea debido a que: ${values.reason}.`,
      ),
      text(
        `2. EL REQUERIMIENTO: que mediante la comunicación de fecha ${values.summonsNotifiedOn} se le otorgó al copropietario el término perentorio de ${values.defenseTermDays} para presentar su justificación o excusa debidamente soportada, según lo exige el reglamento interno.`,
      ),
      text(
        `3. VALORACIÓN DE EXCUSAS: que vencido el término de ${values.defenseTermDays}, el propietario NO presentó comunicación alguna, aceptando tácitamente el incumplimiento.`,
      ),
      text(COUNCIL_MINUTES(values, 'imponer la sanción correspondiente')),
      text(
        `5. LA SANCIÓN: que, de conformidad con ${values.sanctionBasis}, el incumplimiento en la participación no justificada a la Asamblea General conlleva una multa por valor de ${values.sanctionAmount}, suma equivalente a ${values.sanctionEquivalence}.`,
      ),
      heading('RESUELVE:'),
      text(
        `ARTÍCULO PRIMERO: IMPONER sanción pecuniaria por el incumplimiento en la participación a la Asamblea General al inmueble ${values.unitLocation} por valor de ${values.sanctionAmount}, suma equivalente a ${values.sanctionEquivalence}.`,
      ),
      CHARGE_ARTICLE(values.accountingChargeOn),
      ...DEFENSE_MECHANISMS(values),
      text('COMUNÍQUESE, NOTIFÍQUESE Y CÚMPLASE.', true),
      text(`Dado en ${values.tenantCity}, el ${values.issuedOn}.`),
      ...signature(
        'Atentamente,',
        'CONSEJO DE ADMINISTRACIÓN',
        values.tenantName,
      ),
    ],
  }),

  [SanctionDocumentKind.NoSanctionResolution]: defineTemplate({
    kind: SanctionDocumentKind.NoSanctionResolution,
    title: 'Resolución de no imposición de sanción',
    variables: [...RESOLUTION_VARIABLES, 'defenseStatement', 'councilConcept'],
    blocks: (values) => [
      ...resolutionHeader(values),
      text(
        `1. EL HECHO: que el día ${values.assemblyDate} se llevó a cabo la Asamblea General de Propietarios, acto en el cual el propietario de la unidad ${values.unitLocation} fue requerido por la siguiente situación: ${values.reason}.`,
      ),
      text(
        `2. EL REQUERIMIENTO: que mediante la comunicación de fecha ${values.summonsNotifiedOn} se le otorgó al copropietario el término perentorio de ${values.defenseTermDays} para presentar su justificación o excusa debidamente soportada, según lo exige el reglamento interno.`,
      ),
      text(
        `3. VALORACIÓN DE EXCUSAS: que el propietario presentó la siguiente excusa: «${values.defenseStatement}», y tras ser analizada por el Consejo, esta SÍ cumple con los requisitos de fuerza mayor o caso fortuito exigidos: ${values.councilConcept}`,
      ),
      text(COUNCIL_MINUTES(values, 'no imponer la sanción correspondiente')),
      heading('RESUELVE:'),
      text(
        `ARTÍCULO PRIMERO: NO IMPONER sanción pecuniaria por el incumplimiento en la participación a la Asamblea General al inmueble ${values.unitLocation} por valor de ${values.sanctionAmount}, suma equivalente a ${values.sanctionEquivalence}.`,
      ),
      text(
        'ARTÍCULO SEGUNDO: ELIMINAR cualquier anotación preventiva en el sistema de administración que impida el libre ejercicio de los derechos del copropietario.',
      ),
      text('COMUNÍQUESE, NOTIFÍQUESE Y CÚMPLASE.', true),
      text(`Dado en ${values.tenantCity}, el ${values.issuedOn}.`),
      ...signature('Atentamente,', values.tenantName),
    ],
  }),

  [SanctionDocumentKind.AppealDismissed]: defineTemplate({
    kind: SanctionDocumentKind.AppealDismissed,
    title: 'Decisión del recurso de reposición',
    variables: [
      ...APPEAL_DECISION_VARIABLES,
      'sanctionAmount',
      'judicialDeadline',
      'accountingChargeOn',
    ],
    blocks: (values) => [
      ...appealDecisionHeader(values),
      text(
        'Los motivos expuestos no desvirtúan la ocurrencia de la falta ni la validez de las pruebas recaudadas inicialmente por la Administración.',
      ),
      text(values.councilConcept),
      heading('3. DECISIÓN (RESUELVE)'),
      text(
        `ARTÍCULO PRIMERO: CONFIRMAR en todas sus partes la sanción impuesta mediante la Resolución No. ${values.resolutionNumber}.`,
      ),
      text(
        `ARTÍCULO SEGUNDO: RATIFICAR el cobro de la multa por valor de ${values.sanctionAmount}, la cual deberá ser cancelada en los términos establecidos.`,
      ),
      text(
        `ARTÍCULO TERCERO: AGOTAMIENTO DE LA VÍA INTERNA. Se informa al interesado que con la presente decisión se da por terminada la etapa de reclamación ante los órganos de administración del ${values.tenantName}.`,
      ),
      text(
        `ARTÍCULO CUARTO: RECURSOS JUDICIALES. Se reitera que, de persistir la inconformidad, el sancionado podrá acudir ante la justicia ordinaria mediante el recurso de impugnación ante un Juez Civil, antes del ${values.judicialDeadline} (un mes calendario contado desde la notificación de la presente decisión), según lo previsto en el artículo 62 de la Ley 675 de 2001.`,
      ),
      text(
        `ARTÍCULO QUINTO: CARGUE. Si no se acude ante el Juez Civil dentro de ese término, la Administración procederá con el cobro de la multa en el estado de cuenta del inmueble a partir del ${values.accountingChargeOn}.`,
      ),
      text('COMUNÍQUESE Y CÚMPLASE.', true),
      ...signature('CONSEJO DE ADMINISTRACIÓN', values.tenantName),
    ],
  }),

  [SanctionDocumentKind.AppealGranted]: defineTemplate({
    kind: SanctionDocumentKind.AppealGranted,
    title: 'Decisión del recurso de reposición',
    variables: APPEAL_DECISION_VARIABLES,
    blocks: (values) => [
      ...appealDecisionHeader(values),
      text(
        'El residente aportó pruebas contundentes que justifican su conducta o demuestran un error en el reporte inicial.',
      ),
      text(values.councilConcept),
      heading('3. DECISIÓN (RESUELVE)'),
      text(
        `ARTÍCULO PRIMERO: REVOCAR en todas sus partes la sanción impuesta mediante la Resolución No. ${values.resolutionNumber}.`,
      ),
      text(
        'ARTÍCULO SEGUNDO: ORDENAR a la Administración el archivo del expediente sancionatorio.',
      ),
      text('COMUNÍQUESE Y CÚMPLASE.', true),
      ...signature('CONSEJO DE ADMINISTRACIÓN', values.tenantName),
    ],
  }),

  [SanctionDocumentKind.AccountingOrder]: defineTemplate({
    kind: SanctionDocumentKind.AccountingOrder,
    title: 'Orden de cargue contable',
    variables: [
      'tenantName',
      'issuedOn',
      'processCode',
      'resolutionNumber',
      'unitLocation',
      'ownerNames',
      'sanctionAmount',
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
        ['PROPIETARIO / RESPONSABLE', values.ownerNames],
      ),
      heading('2. DETALLES DE LA SANCIÓN PECUNIARIA'),
      text(
        'De conformidad con la Resolución de Sanción debidamente notificada y en firme, se autoriza el cargue de los siguientes valores:',
      ),
      fields(
        [
          'CONCEPTO',
          'Multa por incumplimiento en la participación a la Asamblea General de Copropietarios',
        ],
        ['VALOR EN PESOS', values.sanctionAmount],
        ['FECHA DE APLICACIÓN', values.accountingChargeOn],
      ),
      heading('3. ESTADO DEL PROCESO'),
      text('El suscrito Presidente del Consejo certifica que:'),
      {
        type: 'list',
        items: [
          'La resolución fue notificada respetando el debido proceso.',
          values.appealOutcome,
        ],
      },
      heading('4. INSTRUCCIÓN AL ÁREA CONTABLE'),
      text(
        'Se solicita al Administrador de la copropiedad proceder con el registro de esta obligación en la cuenta auxiliar de «Multas y Sanciones» del inmueble referido. Este valor afectará la expedición del certificado de Paz y Salvo hasta que sea cancelado en su totalidad.',
      ),
    ],
  }),
};
