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
};
