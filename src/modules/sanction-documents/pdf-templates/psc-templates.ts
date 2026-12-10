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
};
