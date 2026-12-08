import { SanctionDocumentKind } from '../../sanction-cases/entities/sanction-document.entity';
import { defineTemplate, fields, heading, text } from './pdf-template';

const CLOSURE_VARIABLES = [
  'tenantName',
  'processCode',
  'issuedOn',
  'unitLocation',
] as const;

const FINAL_CONSIDERATIONS =
  'Que, una vez analizado el estado actual del proceso, se constata que se ha garantizado el Debido Proceso y que no existen actuaciones pendientes por surtir ante este Consejo de Administración o la Asamblea General.';

const closureHeader = (values: {
  tenantName: string;
  processCode: string;
  issuedOn: string;
  unitLocation: string;
}) => [
  text(values.tenantName, true),
  fields(
    ['EXPEDIENTE No', values.processCode],
    ['FECHA DE CIERRE', values.issuedOn],
    ['UNIDAD PRIVADA', values.unitLocation],
  ),
];

const ORDER_REMOVE_ANNOTATIONS =
  'ELIMINAR cualquier anotación preventiva en el sistema de administración que impida el libre ejercicio de los derechos del copropietario.';

/** Autos de cierre: su texto no depende del tipo de proceso (IPA y PSC). */
export const CLOSURE_TEMPLATES = {
  [SanctionDocumentKind.ClosurePaid]: defineTemplate({
    kind: SanctionDocumentKind.ClosurePaid,
    title: 'Auto de cierre por pago',
    variables: [...CLOSURE_VARIABLES, 'accountingVoucher'],
    blocks: (values) => [
      ...closureHeader(values),
      heading('1. MOTIVO DEL CIERRE'),
      text(
        'El Consejo de Administración, en uso de sus facultades, ordena el cierre definitivo y archivo del presente expediente por la siguiente razón:',
      ),
      text(
        `PAGO TOTAL DE LA SANCIÓN: se verificó el ingreso del dinero al fondo de imprevistos o cuenta del conjunto. Soporte contable ${values.accountingVoucher}.`,
      ),
      heading('2. CONSIDERACIONES FINALES'),
      text(FINAL_CONSIDERATIONS),
    ],
  }),
  [SanctionDocumentKind.ClosureRevoked]: defineTemplate({
    kind: SanctionDocumentKind.ClosureRevoked,
    title: 'Auto de cierre por revocatoria',
    variables: CLOSURE_VARIABLES,
    blocks: (values) => [
      ...closureHeader(values),
      heading('1. MOTIVO DEL CIERRE'),
      text(
        'El Consejo de Administración, en uso de sus facultades, ordena el cierre definitivo y archivo del presente expediente por la siguiente razón:',
      ),
      text(
        'REVOCACIÓN DE LA SANCIÓN: tras los descargos, el recurso de reposición o la impugnación, se decidió no imponer o anular la sanción.',
      ),
      heading('2. CONSIDERACIONES FINALES'),
      text(FINAL_CONSIDERATIONS),
      heading('3. ÓRDENES ADMINISTRATIVAS'),
      text(ORDER_REMOVE_ANNOTATIONS),
    ],
  }),
  [SanctionDocumentKind.ClosureExpiredTerms]: defineTemplate({
    kind: SanctionDocumentKind.ClosureExpiredTerms,
    title: 'Auto de cierre por vencimiento de términos',
    variables: CLOSURE_VARIABLES,
    blocks: (values) => [
      ...closureHeader(values),
      heading('1. MOTIVO DEL CIERRE'),
      text(
        'Se cumplió el plazo máximo establecido en el Reglamento de Propiedad Horizontal y la Ley 675 de 2001 (art. 60) sin que se profiriera o notificara una decisión de fondo, operando el cierre por garantía del debido proceso.',
      ),
      heading('2. CONSIDERACIONES FINALES'),
      text(FINAL_CONSIDERATIONS),
      heading('3. ÓRDENES ADMINISTRATIVAS'),
      text(ORDER_REMOVE_ANNOTATIONS),
    ],
  }),
};
