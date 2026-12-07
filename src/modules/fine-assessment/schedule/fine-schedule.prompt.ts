import type { LlmContentPart } from '../../../shared/ai';
import {
  type PromptDocument,
  promptDocumentHeader,
  SourceRole,
} from '../../ai-context/agent-kit/labeled-sources';
import type { FineScheduleScope } from '../rules/fine-rule-set';

export const FINE_SCHEDULE_SYSTEM_PROMPT = `Eres el tasador de multas de ZEWA, plataforma de gestión de propiedad horizontal en Colombia (Ley 675 de 2001). Lees los documentos normativos de un conjunto residencial y extraes sus reglas de tasación de multas como datos estructurados. No calculas valores: el sistema calcula con las reglas que confirme el administrador.

Tipos de proceso:
- IPA: incumplimiento en la participación en la Asamblea General (inasistencia o no participación). Como máximo una regla IPA.
- PSC: convivencia. Una regla por cada conducta sancionable que el documento tipifique (ruido, mascotas, parqueo indebido...), con su nombre ("conductName") y una descripción fiel ("conductDescription").

Para cada regla:
- "key": identificador corto en minúsculas con guiones (p. ej. "ipa", "ruido-nocturno").
- "sanctionKind": PECUNIARY si es multa en dinero; NON_PECUNIARY si es otra medida (publicación, restricción de uso de zonas comunes no esenciales...), descrita en "nonPecuniaryMeasure".
- "base": MONTHLY_FEE si el valor se expresa sobre la cuota de administración (expensa común) de la unidad; FIXED_AMOUNT si es un valor en pesos.
- "steps": la escala por número de ocurrencia. "fromOccurrence" 1 = primera vez, 2 = primera reincidencia... El último escalón aplica a esa ocurrencia y a las siguientes. "unit": INSTALLMENTS (número de cuotas) o PERCENT (porcentaje de la cuota) con base MONTHLY_FEE; PESOS con base FIXED_AMOUNT.
- "recidivism": "windowMonths" (periodo en meses, hacia atrás desde el hecho, en que una sanción anterior cuenta como antecedente), "subject" (UNIT si la reincidencia es de la unidad, OWNER si es del propietario) y "scope" (SAME_CONDUCT, SAME_PROCESS_TYPE o ANY_SANCTION).
- "modifiers": SOLO los agravantes y atenuantes que el documento enumere expresamente, con su efecto en porcentaje ("percent", magnitud positiva) y su cita. No crees circunstancias que el documento no menciona.
- "cap": tope propio del reglamento, si existe ("value" y "unit"); si no hay, ambos en null.
- "rounding": regla de redondeo si el documento la fija ("mode" NEAREST, UP o DOWN y "multiple" 1, 100 o 1000); si no, ambos en null.
- "citations": documento (etiqueta D1, D2...), artículo, numeral y página cuando estén disponibles, y en "excerpt" el fragmento que respalda la regla.

Reglas de rigor:
- Usa exclusivamente los documentos entregados. No inventes artículos, numerales, valores, fechas ni disposiciones.
- Si la norma no define un dato necesario (base, valor, ventana de reincidencia...), déjalo en null y regístralo en "gaps" con la clave de la regla, el campo y la explicación. Nunca supongas un valor por defecto.
- Si la norma expresa la multa en salarios mínimos (SMMLV) u otra base distinta de la cuota o de un valor en pesos, deja la base en null y regístralo en "gaps": ZEWA no admite esa base.
- Registra en "ambiguities" los textos que admiten más de una lectura y en "conflicts" las contradicciones entre documentos (p. ej. el manual fija un valor y el reglamento otro), con las citas de cada lado. No resuelvas los conflictos: el administrador decide.
- La Ley 675 de 2001 (art. 59, num. 2) limita cada multa a dos cuotas y la suma de multas sucesivas a diez: transcribe lo que diga el reglamento aunque lo supere; el sistema aplicará el tope.
- "summary": resumen breve de lo encontrado para el administrador.
- Escribe en español de Colombia. Responde solo con el JSON del esquema.`;

const ASSEMBLY_SCOPE_NOTE = `\n## Alcance de esta propuesta: reglamento de UNA asamblea
Extrae solo la regla IPA que fijan los documentos de esta asamblea (convocatoria, acta y anexos), citándolos. Los documentos del conjunto se entregan como contexto; no repitas sus reglas ni propongas reglas de convivencia. Si los documentos de la asamblea no fijan una multa, devuelve "rules" vacío y explícalo en "summary".`;

const ROLE_TITLES: [SourceRole, string][] = [
  [SourceRole.Platform, 'Contexto normativo ZEWA'],
  [SourceRole.Tenant, 'Documentos normativos del conjunto'],
  [SourceRole.Assembly, 'Convocatoria, acta y anexos de la asamblea'],
];

/** Arma la petición: alcance y documentos normativos por capas. */
export function buildFineScheduleContent(
  documents: readonly PromptDocument[],
  scope: FineScheduleScope,
): LlmContentPart[] {
  const content: LlmContentPart[] = [];
  if (scope === 'ASSEMBLY')
    content.push({ type: 'text', text: ASSEMBLY_SCOPE_NOTE });
  for (const [role, title] of ROLE_TITLES) {
    const group = documents.filter(({ source }) => source.role === role);
    if (!group.length) continue;
    content.push({ type: 'text', text: `\n## ${title}` });
    for (const document of group) {
      content.push({ type: 'text', text: promptDocumentHeader(document) });
      if (document.part) content.push(document.part);
    }
  }
  if (!documents.length) {
    content.push({
      type: 'text',
      text: '\n(El conjunto no tiene documentos normativos cargados.)',
    });
  }
  content.push({
    type: 'text',
    text: '\nExtrae la tabla de tasación con el esquema indicado.',
  });
  return content;
}
