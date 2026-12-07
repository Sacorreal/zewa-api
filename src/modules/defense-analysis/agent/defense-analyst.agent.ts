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
import { ASSEMBLY_CONTEXT_KIND } from '../../assemblies/assembly-context.source';
import type { DefenseCaseFile } from '../case-file/defense-case-file';
import { verifyConcept, type VerifiedConcept } from './concept-guards';
import { DEFENSE_CONCEPT_SCHEMA } from './defense-concept';
import {
  buildDefenseAnalystContent,
  DEFENSE_ANALYST_SYSTEM_PROMPT,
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
 * normativo del conjunto y de la asamblea del proceso. Solo recomienda: no
 * cambia el estado del proceso ni se comunica con el propietario.
 */
@Injectable()
export class DefenseAnalystAgent {
  constructor(
    private readonly context: AgentContextComposer,
    private readonly llm: LlmProvider,
  ) {}

  /**
   * Normas primero (ZEWA → conjunto → asamblea del proceso) con etiquetas `D`,
   * luego las pruebas con etiquetas `P`. La capa de asamblea se pide con el id
   * del expediente: nunca la de otra asamblea.
   */
  async analyze(
    tenantId: string,
    caseFile: DefenseCaseFile,
  ): Promise<DefenseAnalysisResult> {
    const { layers } = await this.context.compose({
      tenantId,
      process: {
        kind: ASSEMBLY_CONTEXT_KIND,
        referenceId: caseFile.assembly.id,
      },
    });
    const documents = await preparePromptDocuments(
      labelDocuments(layers, caseFile.evidence),
      DEFENSE_DOCUMENTS_BUDGET_BYTES,
    );
    const sources = documents.map(({ source }) => source);

    const result = await this.llm.generateStructured({
      system: DEFENSE_ANALYST_SYSTEM_PROMPT,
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
