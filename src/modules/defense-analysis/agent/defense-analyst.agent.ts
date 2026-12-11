import { Injectable } from '@nestjs/common';
import {
  LlmProvider,
  type LlmProviderName,
  type LlmUsage,
} from '../../../shared/ai';
import { AgentContextComposer } from '../../ai-context/agent-context/agent-context.composer';
import {
  labelDocuments,
  preparePromptDocuments,
} from '../../ai-context/agent-kit/labeled-sources';
import type { DefenseCaseFile } from '../case-file/defense-case-file';
import { verifyConcept, type VerifiedConcept } from './concept-guards';
import { DEFENSE_CONCEPT_SCHEMA } from './defense-concept';
import {
  buildDefenseAnalystContent,
  defenseAnalystSystemPrompt,
} from './defense-analyst.prompt';
import type { DefenseSource } from './defense-sources';
import { parseDefenseConcept } from './parse-defense-concept';

/**
 * Bytes de documentos por petición. Deja margen bajo el límite de los
 * proveedores (p. ej. 32 MB por petición en Anthropic, con base64 de por medio).
 */
export const DEFENSE_DOCUMENTS_BUDGET_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_TOKENS = 32_000;

export interface DefenseAnalysisResult {
  concept: VerifiedConcept;
  sources: DefenseSource[];
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
}

/**
 * Agente analista de descargos: contrasta descargos y pruebas con el marco
 * normativo del conjunto y, si lo hay, con el del proceso (IPA: la
 * asamblea). Solo recomienda: no cambia el estado del proceso ni se comunica
 * con el investigado.
 */
@Injectable()
export class DefenseAnalystAgent {
  constructor(
    private readonly context: AgentContextComposer,
    private readonly llm: LlmProvider,
  ) {}

  /**
   * Normas primero (ZEWA → conjunto → documentos del proceso, si los tiene)
   * con etiquetas `D`, luego las pruebas con etiquetas `P`: las del expediente
   * y las del escrito. La capa de proceso la fija la fuente (en IPA, la
   * asamblea del expediente: nunca la de otra).
   */
  async analyze(
    tenantId: string,
    caseFile: DefenseCaseFile,
  ): Promise<DefenseAnalysisResult> {
    const { layers } = await this.context.compose({
      tenantId,
      ...(caseFile.processContext && { process: caseFile.processContext }),
    });
    const documents = await preparePromptDocuments(
      labelDocuments(layers, [...caseFile.caseEvidence, ...caseFile.evidence]),
      DEFENSE_DOCUMENTS_BUDGET_BYTES,
    );
    const sources = documents.map(({ source }) => source);

    const result = await this.llm.generateStructured({
      system: defenseAnalystSystemPrompt(caseFile.processType),
      content: buildDefenseAnalystContent(caseFile, documents),
      schema: DEFENSE_CONCEPT_SCHEMA,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });

    return {
      concept: verifyConcept(parseDefenseConcept(result.output), sources),
      sources,
      provider: result.provider,
      model: result.model,
      usage: result.usage,
    };
  }
}
