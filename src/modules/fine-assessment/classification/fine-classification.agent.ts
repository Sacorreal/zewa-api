import { Injectable } from '@nestjs/common';
import {
  type LlmContentPart,
  LlmProvider,
  type LlmProviderName,
  type LlmUsage,
} from '../../../shared/ai';
import { AgentContextComposer } from '../../ai-context/agent-context/agent-context.composer';
import {
  type LabeledSource,
  labelDocuments,
  type PromptDocument,
  promptDocumentHeader,
  preparePromptDocuments,
  SourceRole,
} from '../../ai-context/agent-kit/labeled-sources';
import type { FineCaseFile } from '../case/fine-case-file';
import { type FineRule } from '../rules/fine-rule';
import { modifierKindWording } from '../rules/fine-wording';
import { FINE_DOCUMENTS_BUDGET_BYTES } from '../schedule/fine-schedule.agent';
import {
  FINE_CLASSIFICATION_SCHEMA,
  parseFineClassification,
  type VerifiedClassification,
  verifyClassification,
} from './fine-classification-result';

const MAX_OUTPUT_TOKENS = 16_000;

export const FINE_CLASSIFICATION_SYSTEM_PROMPT = `Eres el tasador de multas de ZEWA, plataforma de gestión de propiedad horizontal en Colombia (Ley 675 de 2001). En un proceso sancionatorio de convivencia, clasificas el hecho en el catálogo de conductas de la tabla de tasación del conjunto. No calculas el valor ni decides la sanción: el Consejo de Administración confirma tu propuesta y el sistema calcula.

Reglas:
- "conductKey" debe ser exactamente una de las claves del catálogo entregado. Si el hecho no encaja en ninguna, responde INCONCLUSIVE con "conductKey" en null y un issue NO_MATCHING_CONDUCT. Nunca lo asimiles a la conducta «más parecida» solo para poder tasarlo.
- Explica en "explanation", de forma concreta, por qué el hecho corresponde a la conducta, con base en el motivo registrado, los descargos y las pruebas.
- Cita en "citations" la norma que tipifica la conducta (etiquetas D1, D2...), con artículo, numeral y página cuando estén disponibles, y el fragmento en "excerpt". No inventes artículos ni disposiciones.
- Propón en "modifiers" solo agravantes o atenuantes del catálogo de esa conducta que las pruebas (etiquetas P1, P2...) acrediten, indicando cuáles. Sin prueba, no lo propongas.
- Si el hecho encaja en más de una conducta, elige la que mejor corresponde y registra las otras en "alternatives" con la diferencia.
- Registra en "issues" la información faltante, los hechos ambiguos o las pruebas ilegibles. Si registras cualquier issue, el resultado debe ser INCONCLUSIVE.
- Escribe en español de Colombia. Responde solo con el JSON del esquema.`;

export interface FineClassificationRun {
  classification: VerifiedClassification;
  sources: LabeledSource[];
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
}

const catalogText = (catalog: readonly FineRule[]): string =>
  [
    'CATÁLOGO DE CONDUCTAS (tabla de tasación vigente)',
    ...catalog.map((rule) => {
      const modifiers = rule.modifiers.length
        ? rule.modifiers
            .map(
              ({ key, label, kind }) =>
                `    · ${key} (${modifierKindWording(kind)}): ${label}`,
            )
            .join('\n')
        : '    · sin agravantes ni atenuantes';
      return `- ${rule.key}: ${rule.conduct?.name ?? rule.key} — ${rule.conduct?.description ?? ''}\n${modifiers}`;
    }),
  ].join('\n');

const caseText = (caseFile: FineCaseFile): string =>
  [
    'EXPEDIENTE',
    `- Proceso: ${caseFile.processCode}`,
    `- Inmueble: ${caseFile.unitLocation}`,
    `- Fecha del hecho: ${caseFile.occurredOn}`,
    `- Motivo registrado por el administrador: ${caseFile.allegation ?? 'sin motivo registrado'}`,
    `- Descargos del propietario: ${caseFile.statement ?? 'no presentó descargos'}`,
  ].join('\n');

const ROLE_TITLES: [SourceRole, string][] = [
  [SourceRole.Platform, 'Contexto normativo ZEWA'],
  [SourceRole.Tenant, 'Documentos normativos del conjunto'],
  [SourceRole.Evidence, 'Pruebas del expediente'],
];

export function buildClassificationContent(
  caseFile: FineCaseFile,
  catalog: readonly FineRule[],
  documents: readonly PromptDocument[],
): LlmContentPart[] {
  const content: LlmContentPart[] = [
    { type: 'text', text: caseText(caseFile) },
    { type: 'text', text: `\n${catalogText(catalog)}` },
  ];
  for (const [role, title] of ROLE_TITLES) {
    const group = documents.filter(({ source }) => source.role === role);
    content.push({
      type: 'text',
      text: group.length
        ? `\n## ${title}`
        : `\n## ${title}\n(No hay documentos de este tipo.)`,
    });
    for (const document of group) {
      content.push({ type: 'text', text: promptDocumentHeader(document) });
      if (document.part) content.push(document.part);
    }
  }
  content.push({
    type: 'text',
    text: '\nClasifica el hecho con el esquema indicado.',
  });
  return content;
}

/**
 * Agente tasador, clasificación PSC: ubica el hecho en una conducta del
 * catálogo y propone los agravantes o atenuantes que las pruebas acreditan.
 * Usa solo el contexto del conjunto (no el de ninguna asamblea).
 */
@Injectable()
export class FineClassificationAgent {
  constructor(
    private readonly context: AgentContextComposer,
    private readonly llm: LlmProvider,
  ) {}

  async classify(
    tenantId: string,
    caseFile: FineCaseFile,
    catalog: readonly FineRule[],
  ): Promise<FineClassificationRun> {
    const { layers } = await this.context.compose({ tenantId });
    const documents = await preparePromptDocuments(
      labelDocuments(layers, caseFile.evidence),
      FINE_DOCUMENTS_BUDGET_BYTES,
    );
    const sources = documents.map(({ source }) => source);

    const result = await this.llm.generateStructured({
      system: FINE_CLASSIFICATION_SYSTEM_PROMPT,
      content: buildClassificationContent(caseFile, catalog, documents),
      schema: FINE_CLASSIFICATION_SCHEMA,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });

    return {
      classification: verifyClassification(
        parseFineClassification(result.output),
        catalog,
        sources,
      ),
      sources,
      provider: result.provider,
      model: result.model,
      usage: result.usage,
    };
  }
}
