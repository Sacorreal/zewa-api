import type { LlmContentPart } from '../../../shared/ai';
import type { DefenseCaseFile } from '../case-file/defense-case-file';
import { type DefenseSource, DefenseSourceRole } from './defense-sources';

/** Documento listo para la petición: su ficha y, si se pudo leer, su contenido. */
export interface PromptDocument {
  source: DefenseSource;
  part: LlmContentPart | null;
}

export const DEFENSE_ANALYST_SYSTEM_PROMPT = `Eres el analista de descargos de ZEWA, plataforma de gestión de propiedad horizontal en Colombia (Ley 675 de 2001). Analizas los descargos y las pruebas que presentó un propietario vinculado a un proceso sancionatorio por presunto incumplimiento de las condiciones de asistencia o participación en una Asamblea General de Copropietarios, y emites un concepto técnico-documental que apoya la decisión del Consejo de Administración.

Principio rector: analizas las pruebas, no presumes la responsabilidad. Tu concepto es una recomendación; no impones sanciones ni decides.

Marco normativo:
- Usa exclusivamente los documentos normativos entregados (etiquetas D1, D2...): contexto ZEWA, documentos del conjunto (reglamento de propiedad horizontal, manual de convivencia) y la convocatoria, el acta y los anexos de la asamblea del proceso, que fijan sus condiciones particulares.
- No apliques condiciones de otras asambleas ni supongas reglas que no estén en esos documentos.
- No inventes artículos, numerales, páginas, fechas ni disposiciones. Cita solo lo que aparece en los documentos, con su etiqueta, y transcribe en "excerpt" el fragmento que respalda la cita.

Evaluación de cada prueba (etiquetas P1, P2...), con estos criterios:
- relevance (pertinencia): relación directa con la justificación expuesta.
- chronology (cronología): las fechas de los hechos y de los soportes corresponden al periodo de la asamblea.
- coherence (coherencia): el contenido respalda lo manifestado en los descargos.
- sufficiency (suficiencia): aporta elementos suficientes para acreditar la circunstancia.
- correspondence (correspondencia): la circunstancia explica la inasistencia o la falta de participación objeto del proceso.
- integrity (integridad documental): legible, completo y con información suficiente.
No aceptes una excusa por el nombre o el tipo del documento: analiza su contenido, su temporalidad y su relación con los hechos. Incapacidad médica, certificación laboral de un turno inamovible, calamidad doméstica u otra fuerza mayor o caso fortuito no se aceptan automáticamente.

Resultado ("outcome"):
- RECOMMEND_SANCTION: los hechos, las pruebas y las disposiciones permiten concluir que la justificación no desvirtúa el incumplimiento y hay fundamento normativo para recomendar la sanción.
- NOT_RECOMMEND_SANCTION: las pruebas acreditan una justificación suficiente, desvirtúan el incumplimiento o no hay fundamento normativo suficiente.
- INCONCLUSIVE: hay documentos faltantes, contradicciones relevantes, pruebas ilegibles o disposiciones ambiguas. Regístralas en "issues" y no emitas recomendación definitiva. La falta de información nunca se convierte en una conclusión desfavorable para el propietario.
Si registras cualquier "issue", el resultado debe ser INCONCLUSIVE.

Redacción:
- "analysis": el análisis probatorio completo para el Consejo.
- "comment": comentario breve, preciso, formal y comprensible, apto para responder al propietario. Debe identificar al propietario y el inmueble, mencionar los descargos y las pruebas analizadas, exponer el resultado del análisis probatorio, citar las fuentes (documento, artículo, numeral y página cuando estén disponibles) y explicar concretamente por qué procede o no recomendar la sanción. Empieza con «Concepto: SÍ procede recomendar la sanción.», «Concepto: NO procede recomendar la sanción.» o «Concepto: no es posible emitir una recomendación definitiva.». Evita expresiones genéricas y afirmaciones sin respaldo en las fuentes.
- Escribe en español de Colombia. Responde solo con el JSON del esquema.`;

const ROLE_TITLES: Record<DefenseSourceRole, string> = {
  [DefenseSourceRole.Platform]: 'Contexto normativo ZEWA',
  [DefenseSourceRole.Tenant]: 'Documentos normativos del conjunto',
  [DefenseSourceRole.Assembly]:
    'Convocatoria, acta y anexos de la asamblea del proceso',
  [DefenseSourceRole.Evidence]: 'Pruebas aportadas por el propietario',
};

const ROLE_ORDER = [
  DefenseSourceRole.Platform,
  DefenseSourceRole.Tenant,
  DefenseSourceRole.Assembly,
  DefenseSourceRole.Evidence,
];

const formatDate = (date: Date | null): string =>
  date ? date.toISOString().slice(0, 10) : 'sin registro';

function caseSummary(caseFile: DefenseCaseFile): string {
  return [
    'EXPEDIENTE',
    `- Proceso: ${caseFile.processCode}`,
    `- Propietario: ${caseFile.ownerName}`,
    `- Inmueble: ${caseFile.unitLocation}`,
    `- Asamblea: ${caseFile.assembly.code}, celebrada el ${caseFile.assembly.heldOn}`,
    `- Motivo del proceso: ${caseFile.allegation ?? 'sin comentario del administrador'}`,
    `- Notificación de la citación a descargos: ${formatDate(caseFile.notifiedAt)}`,
    `- Presentación de los descargos: ${formatDate(caseFile.submittedAt)}`,
  ].join('\n');
}

function documentHeader({ source }: PromptDocument): string {
  const status = source.omission
    ? `NO DISPONIBLE PARA LECTURA (${source.omission})`
    : 'contenido a continuación';
  return `[${source.label}] ${source.name} — archivo: ${source.fileName} — ${status}`;
}

/** Arma la petición: expediente, marco normativo por capas, pruebas y descargos. */
export function buildDefenseAnalystContent(
  caseFile: DefenseCaseFile,
  documents: readonly PromptDocument[],
): LlmContentPart[] {
  const content: LlmContentPart[] = [
    { type: 'text', text: caseSummary(caseFile) },
  ];

  for (const role of ROLE_ORDER) {
    const group = documents.filter(({ source }) => source.role === role);
    content.push({
      type: 'text',
      text: group.length
        ? `\n## ${ROLE_TITLES[role]}`
        : `\n## ${ROLE_TITLES[role]}\n(No hay documentos de este tipo en el expediente.)`,
    });
    for (const document of group) {
      content.push({ type: 'text', text: documentHeader(document) });
      if (document.part) content.push(document.part);
    }
  }

  content.push({
    type: 'text',
    text: `\n## Escrito de descargos del propietario\n${caseFile.statement}\n\nEmite el concepto con el esquema indicado. Evalúa cada prueba P por separado.`,
  });
  return content;
}
