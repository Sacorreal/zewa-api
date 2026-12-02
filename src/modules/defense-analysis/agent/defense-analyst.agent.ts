import { Injectable } from '@nestjs/common';
import {
  LlmProvider,
  type LlmProviderName,
  type LlmUsage,
  prepareDocuments,
} from '../../../shared/ai';
import { AgentContextComposer } from '../../ai-context/agent-context/agent-context.composer';
import {
  type ContextDocumentRef,
  ContextLayerScope,
} from '../../ai-context/agent-context/agent-context.types';
import { ASSEMBLY_CONTEXT_KIND } from '../../assemblies/assembly-context.source';
import type { DefenseCaseFile } from '../case-file/defense-case-file';
import { verifyConcept, type VerifiedConcept } from './concept-guards';
import { DEFENSE_CONCEPT_SCHEMA } from './defense-concept';
import {
  buildDefenseAnalystContent,
  DEFENSE_ANALYST_SYSTEM_PROMPT,
} from './defense-analyst.prompt';
import { type DefenseSource, DefenseSourceRole } from './defense-sources';
import { parseDefenseConcept } from './parse-defense-concept';

/**
 * Bytes de documentos por petición. Deja margen bajo el límite de los
 * proveedores (p. ej. 32 MB por petición en Anthropic, con base64 de por medio).
 */
export const DEFENSE_DOCUMENTS_BUDGET_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_TOKENS = 32_000;

const LAYER_ROLES: Record<ContextLayerScope, DefenseSourceRole> = {
  [ContextLayerScope.Platform]: DefenseSourceRole.Platform,
  [ContextLayerScope.Tenant]: DefenseSourceRole.Tenant,
  [ContextLayerScope.Process]: DefenseSourceRole.Assembly,
};

export interface DefenseAnalysisResult {
  concept: VerifiedConcept;
  sources: DefenseSource[];
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
}

interface LabeledDocument {
  label: string;
  role: DefenseSourceRole;
  ref: ContextDocumentRef;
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

  async analyze(
    tenantId: string,
    caseFile: DefenseCaseFile,
  ): Promise<DefenseAnalysisResult> {
    const labeled = await this.labeledDocuments(tenantId, caseFile);
    const prepared = await prepareDocuments(
      labeled.map(({ ref }) => ref),
      DEFENSE_DOCUMENTS_BUDGET_BYTES,
    );
    const documents = prepared.map(({ part, omission }, index) => {
      const { label, role, ref } = labeled[index];
      const source: DefenseSource = {
        label,
        role,
        documentId: ref.id,
        name: ref.name,
        fileName: ref.fileName,
        omission,
      };
      return { source, part };
    });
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

  /**
   * Normas primero (ZEWA → conjunto → asamblea del proceso) con etiquetas `D`,
   * luego las pruebas con etiquetas `P`. La capa de asamblea se pide con el id
   * del expediente: nunca la de otra asamblea.
   */
  private async labeledDocuments(
    tenantId: string,
    caseFile: DefenseCaseFile,
  ): Promise<LabeledDocument[]> {
    const { layers } = await this.context.compose({
      tenantId,
      process: {
        kind: ASSEMBLY_CONTEXT_KIND,
        referenceId: caseFile.assembly.id,
      },
    });
    const normative = layers.flatMap(({ scope, documents }) =>
      documents.map((ref) => ({ role: LAYER_ROLES[scope], ref })),
    );
    return [
      ...normative.map((document, index) => ({
        ...document,
        label: `D${index + 1}`,
      })),
      ...caseFile.evidence.map((ref, index) => ({
        role: DefenseSourceRole.Evidence,
        ref,
        label: `P${index + 1}`,
      })),
    ];
  }
}
