/**
 * Catálogo único de las variables de las plantillas del expediente (PDF y
 * correos). La clave técnica es la del requerimiento; el valor, el nombre con
 * que aparece en las plantillas.
 */
export const TEMPLATE_VARIABLES = {
  tenantName: 'NOMBRE CONJUNTO',
  tenantCity: 'CIUDAD',
  processCode: 'NUMERO DE EXPEDIENTE',
  unitLocation: 'UBICACION UNIDAD PRIVADA',
  ownerNames: 'NOMBRE PROPIETARIO',
  reason: 'MOTIVO',
  assemblyDate: 'FECHA ASAMBLEA',
  sanctionAmount: 'VALOR SANCION',
  sanctionEquivalence: 'EQUIVALENCIA SANCION',
  sanctionBasis: 'FUNDAMENTO TASACION',
  defenseTermDays: 'DIAS PARA PRESENTAR DESCARGOS',
  appealTermDays: 'DIAS IMPUGNACION RESOLUCION ANTE EL CONSEJO',
  councilResponseDays: 'DIAS RESPUESTA CONSEJO',
  issuedOn: 'FECHA DOCUMENTO',
  summonsNotifiedOn: 'FECHA NOTIFICACION CITACION',
  defenseDeadline: 'FECHA LIMITE DESCARGOS',
  resolutionIssuedOn: 'FECHA RESOLUCION',
  appealDeadline: 'FECHA LIMITE REPOSICION',
  judicialDeadline: 'FECHA VENCIMIENTO IMPUGNACION JUDICIAL',
  accountingChargeOn: 'FECHA CARGUE CONTABILIDAD',
  appealFiledOn: 'FECHA RECURSO',
  resolutionNumber: 'NUMERO RESOLUCION',
  defenseFormUrl: 'ENLACE FORMULARIO DESCARGOS',
  appealFormUrl: 'ENLACE FORMULARIO REPOSICION',
  caseStatusUrl: 'ENLACE CONSULTA EXPEDIENTE',
  recipientName: 'NOMBRE DESTINATARIO',
  defenseStatement: 'TEXTO DESCARGOS',
  appealStatement: 'TEXTO RECURSO',
  councilConcept: 'CONCEPTO CONSEJO',
  councilMinutesNumber: 'NUMERO ACTA CONSEJO',
  councilSessionDate: 'FECHA SESION CONSEJO',
  appealOutcome: 'TRAMITE DE RECURSOS',
  accountingVoucher: 'NUMERO SOPORTE CONTABLE',
  // Flujo PSC: hecho, partes y clasificación (FLUJO PSC, apartado 4).
  councilAuthorityBasis: 'FUNDAMENTO COMPETENCIA CONSEJO',
  occurredOn: 'FECHA HECHO',
  occurredTime: 'HORA HECHO',
  occurredPlace: 'LUGAR HECHO',
  reportSource: 'FUENTE REPORTE',
  offenderCapacity: 'CALIDAD INFRACTOR',
  respondentNames: 'NOMBRE RESPONSABLE',
  respondentCapacity: 'CALIDAD RESPONSABLE',
  evidenceList: 'RELACION PRUEBAS',
  conduct: 'CONDUCTA',
  infringedRule: 'NORMA INFRINGIDA',
  appliedModifiers: 'AGRAVANTES Y ATENUANTES',
  precedentsSummary: 'ANTECEDENTES',
  nextStep: 'SIGUIENTE ACTUACION',
  // Flujo PSC: variables según la clase de sanción.
  sanctionAmountInWords: 'VALOR SANCION EN LETRAS',
  nonPecuniaryMeasure: 'MEDIDA NO PECUNIARIA',
  sanctionDescription: 'DESCRIPCION SANCION',
  enforcementOrder: 'ORDEN EJECUCION SANCION',
  enforcementNotice: 'AVISO EJECUCION SANCION',
  // Flujo PSC: variables de los correos.
  notifiedDocument: 'DOCUMENTO NOTIFICADO',
  notifier: 'EMISOR NOTIFICACION',
  documentInstructions: 'INDICACIONES DOCUMENTO',
  caseUrl: 'ENLACE EXPEDIENTE ZEWA',
  conciliationHearingDate: 'FECHA AUDIENCIA CONCILIACION',
  conciliationHearingTime: 'HORA AUDIENCIA CONCILIACION',
  conciliationHearingPlace: 'LUGAR AUDIENCIA CONCILIACION',
  conciliationWaiverUrl: 'ENLACE RENUNCIA CONCILIACION',
  // Flujo PSC: conciliación previa (paso 5.3.1).
  conciliationParties: 'PARTES CONCILIACION',
  conciliationBasis: 'FUNDAMENTO CONCILIACION',
  conciliationTermDays: 'DIAS CONCILIACION COMITE',
  conciliationDeadline: 'FECHA LIMITE CONCILIACION',
  conciliationOutcome: 'RESULTADO CONCILIACION',
  conciliationWaiverReason: 'MOTIVO RENUNCIA CONCILIACION',
  conciliationCommitments: 'COMPROMISOS CONCILIACION',
  measureStartsOn: 'FECHA INICIO MEDIDA',
  // Flujo PSC: decisión.
  defenseSummary: 'RESUMEN DESCARGOS',
  measureEndsOn: 'FECHA FIN MEDIDA',
  measureFulfillment: 'CUMPLIMIENTO MEDIDA',
} as const;

export type TemplateVariable = keyof typeof TEMPLATE_VARIABLES;

/** Valores disponibles; un valor vacío cuenta como faltante. */
export type TemplateValues = Partial<
  Record<TemplateVariable, string | null | undefined>
>;

export type ResolvedVariables<K extends TemplateVariable> = Record<K, string>;

/** Falta al menos una variable: el documento no se genera. */
export class MissingTemplateVariablesError extends Error {
  constructor(readonly missing: readonly TemplateVariable[]) {
    super(
      `Faltan datos para generar el documento: ${missing
        .map((key) => `[${TEMPLATE_VARIABLES[key]}]`)
        .join(', ')}.`,
    );
    this.name = 'MissingTemplateVariablesError';
  }
}

/**
 * Resuelve las variables que declara una plantilla. Nunca devuelve un valor
 * vacío: si falta alguna, lanza `MissingTemplateVariablesError` con todas.
 */
export function resolveTemplateVariables<K extends TemplateVariable>(
  required: readonly K[],
  values: TemplateValues,
): ResolvedVariables<K> {
  const missing = required.filter((key) => !values[key]?.trim());
  if (missing.length) throw new MissingTemplateVariablesError(missing);
  return Object.fromEntries(
    required.map((key) => [key, values[key]!.trim()]),
  ) as ResolvedVariables<K>;
}
