import type { LlmContentPart } from '../../../shared/ai';
import {
  type PromptDocument,
  promptDocumentHeader,
} from '../../ai-context/agent-kit/labeled-sources';
import type { DefenseCaseFile } from '../case-file/defense-case-file';
import { DEFENSE_STAGE_LABELS } from '../defense-stage';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { DefenseSourceRole } from './defense-sources';

export type { PromptDocument };

/** Lo que cambia del analista según el objeto del proceso. */
interface AnalystFocus {
  /** De quién y de qué proceso son los descargos. */
  subject: string;
  /** Documentos normativos que fijan las reglas del proceso y su límite. */
  normative: string;
  chronology: string;
  correspondence: string;
  /** Advertencias propias de la valoración del tipo de proceso. */
  caution: string;
  /** «el propietario», «el investigado». */
  party: string;
}

const FOCUS: Record<SanctionProcessType, AnalystFocus> = {
  [SanctionProcessType.AssemblyParticipation]: {
    subject:
      'un propietario vinculado a un proceso sancionatorio por presunto incumplimiento de las condiciones de asistencia o participación en una Asamblea General de Copropietarios',
    normative: `- Usa exclusivamente los documentos normativos entregados (etiquetas D1, D2...): contexto ZEWA, documentos del conjunto (reglamento de propiedad horizontal, manual de convivencia) y la convocatoria, el acta y los anexos de la asamblea del proceso, que fijan sus condiciones particulares.
- No apliques condiciones de otras asambleas ni supongas reglas que no estén en esos documentos.`,
    chronology:
      'las fechas de los hechos y de los soportes corresponden al periodo de la asamblea.',
    correspondence:
      'la circunstancia explica la inasistencia o la falta de participación objeto del proceso.',
    caution:
      'No aceptes una excusa por el nombre o el tipo del documento: analiza su contenido, su temporalidad y su relación con los hechos. Incapacidad médica, certificación laboral de un turno inamovible, calamidad doméstica u otra fuerza mayor o caso fortuito no se aceptan automáticamente.',
    party: 'el propietario',
  },
  [SanctionProcessType.Coexistence]: {
    subject:
      'la persona responsable de una unidad privada (quien reside en ella: arrendatario o propietario) vinculada a un proceso sancionatorio de convivencia por un presunto incumplimiento del reglamento de propiedad horizontal o del manual de convivencia',
    normative: `- Usa exclusivamente los documentos normativos entregados (etiquetas D1, D2...): contexto ZEWA y documentos del conjunto (reglamento de propiedad horizontal, manual de convivencia).
- La conducta y la norma son las de la citación a descargos: no recalifiques el hecho. Si los descargos muestran que corresponde a otra conducta o que un agravante no se acredita, explícalo; esa sanción no podría imponerse.`,
    chronology:
      'las fechas y horas de los soportes corresponden al momento y al lugar del hecho reportado.',
    correspondence:
      'la circunstancia desvirtúa la ocurrencia del hecho, su atribución al investigado o lo justifica.',
    caution:
      'Las primeras pruebas P son las del registro del hecho, aportadas por la administración: verifica si acreditan el hecho con modo, tiempo y lugar. No existe falta sin prueba: si las pruebas del expediente no acreditan el hecho, no recomiendes la sanción aunque no haya descargos convincentes. No aceptes una justificación por el nombre o el tipo del documento: analiza su contenido.',
    party: 'el investigado',
  },
};

/** Instrucciones del analista para el tipo de proceso del expediente. */
export function defenseAnalystSystemPrompt(type: SanctionProcessType): string {
  const focus = FOCUS[type];
  return `Eres el analista de descargos de ZEWA, plataforma de gestión de propiedad horizontal en Colombia (Ley 675 de 2001). Analizas los descargos y las pruebas que presentó ${focus.subject}, y emites un concepto técnico-documental que apoya la decisión del Consejo de Administración.

Principio rector: analizas las pruebas, no presumes la responsabilidad. Tu concepto es una recomendación; no impones sanciones ni decides.

Marco normativo:
${focus.normative}
- No inventes artículos, numerales, páginas, fechas ni disposiciones. Cita solo lo que aparece en los documentos, con su etiqueta, y transcribe en "excerpt" el fragmento que respalda la cita.

Evaluación de cada prueba (etiquetas P1, P2...), con estos criterios:
- relevance (pertinencia): relación directa con la justificación expuesta.
- chronology (cronología): ${focus.chronology}
- coherence (coherencia): el contenido respalda lo manifestado en los descargos.
- sufficiency (suficiencia): aporta elementos suficientes para acreditar la circunstancia.
- correspondence (correspondencia): ${focus.correspondence}
- integrity (integridad documental): legible, completo y con información suficiente.
${focus.caution}

Resultado ("outcome"):
- RECOMMEND_SANCTION: los hechos, las pruebas y las disposiciones permiten concluir que la justificación no desvirtúa el incumplimiento y hay fundamento normativo para recomendar la sanción.
- NOT_RECOMMEND_SANCTION: las pruebas acreditan una justificación suficiente, desvirtúan el incumplimiento o no hay fundamento normativo suficiente.
- INCONCLUSIVE: hay documentos faltantes, contradicciones relevantes, pruebas ilegibles o disposiciones ambiguas. Regístralas en "issues" y no emitas recomendación definitiva. La falta de información nunca se convierte en una conclusión desfavorable para ${focus.party}.
Si registras cualquier "issue", el resultado debe ser INCONCLUSIVE.

Redacción:
- "analysis": el análisis probatorio completo para el Consejo.
- "comment": comentario breve, preciso, formal y comprensible, apto para responder a ${focus.party}. Debe identificar a ${focus.party} y el inmueble, mencionar los descargos y las pruebas analizadas, exponer el resultado del análisis probatorio, citar las fuentes (documento, artículo, numeral y página cuando estén disponibles) y explicar concretamente por qué procede o no recomendar la sanción. Empieza con «Concepto: SÍ procede recomendar la sanción.», «Concepto: NO procede recomendar la sanción.» o «Concepto: no es posible emitir una recomendación definitiva.». Evita expresiones genéricas y afirmaciones sin respaldo en las fuentes.
- Escribe en español de Colombia. Responde solo con el JSON del esquema.`;
}

const NORMATIVE_TITLES = {
  [DefenseSourceRole.Platform]: 'Contexto normativo ZEWA',
  [DefenseSourceRole.Tenant]: 'Documentos normativos del conjunto',
  [DefenseSourceRole.Assembly]:
    'Documentos del proceso (convocatoria, acta y anexos de la asamblea)',
} as const;

const NORMATIVE_ORDER = [
  DefenseSourceRole.Platform,
  DefenseSourceRole.Tenant,
  DefenseSourceRole.Assembly,
] as const;

const formatDate = (date: Date | null): string =>
  date ? date.toISOString().slice(0, 10) : 'sin registro';

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

function caseSummary(caseFile: DefenseCaseFile): string {
  return [
    'EXPEDIENTE',
    `- Proceso: ${caseFile.processCode}`,
    `- ${capitalize(caseFile.respondent.capacity)}: ${caseFile.respondent.name}`,
    `- Inmueble: ${caseFile.unitLocation}`,
    ...caseFile.matter.map((line) => `- ${line}`),
    `- Motivo del proceso: ${caseFile.allegation ?? 'sin comentario del administrador'}`,
    `- Escrito analizado: ${DEFENSE_STAGE_LABELS[caseFile.stage]}`,
    `- Notificación del acto que se contesta: ${formatDate(caseFile.notifiedAt)}`,
    `- Presentación del escrito: ${formatDate(caseFile.submittedAt)}`,
  ].join('\n');
}

function documentGroup(
  title: string,
  group: readonly PromptDocument[],
): LlmContentPart[] {
  const content: LlmContentPart[] = [
    {
      type: 'text',
      text: group.length
        ? `\n## ${title}`
        : `\n## ${title}\n(No hay documentos de este tipo en el expediente.)`,
    },
  ];
  for (const document of group) {
    content.push({ type: 'text', text: promptDocumentHeader(document) });
    if (document.part) content.push(document.part);
  }
  return content;
}

/**
 * Arma la petición: expediente, marco normativo por capas, pruebas del
 * expediente (si las hay), pruebas del escrito y el escrito.
 */
export function buildDefenseAnalystContent(
  caseFile: DefenseCaseFile,
  documents: readonly PromptDocument[],
): LlmContentPart[] {
  const party = caseFile.respondent.capacity;
  const content: LlmContentPart[] = [
    { type: 'text', text: caseSummary(caseFile) },
  ];
  for (const role of NORMATIVE_ORDER) {
    content.push(
      ...documentGroup(
        NORMATIVE_TITLES[role],
        documents.filter(({ source }) => source.role === role),
      ),
    );
  }
  // Las pruebas llegan en orden: primero las del expediente, luego las del escrito.
  const evidence = documents.filter(
    ({ source }) => source.role === DefenseSourceRole.Evidence,
  );
  const caseCount = caseFile.caseEvidence.length;
  if (caseCount) {
    content.push(
      ...documentGroup(
        'Pruebas del expediente aportadas por la administración',
        evidence.slice(0, caseCount),
      ),
    );
  }
  content.push(
    ...documentGroup(
      `Pruebas aportadas por el ${party}`,
      evidence.slice(caseCount),
    ),
  );
  content.push({
    type: 'text',
    text: `\n## Escrito de ${DEFENSE_STAGE_LABELS[caseFile.stage]} del ${party}\n${caseFile.statement}\n\nEmite el concepto con el esquema indicado. Evalúa cada prueba P por separado.`,
  });
  return content;
}
