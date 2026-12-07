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
import type { ScheduleProposalRun } from './fine-schedule-proposal';
import {
  FINE_SCHEDULE_PROPOSAL_SCHEMA,
  parseFineScheduleProposal,
} from './fine-schedule-proposal';
import {
  buildFineScheduleContent,
  FINE_SCHEDULE_SYSTEM_PROMPT,
} from './fine-schedule.prompt';
import { verifyScheduleProposal } from './schedule-guards';

/** Mismo presupuesto que el analista: margen bajo el límite de los proveedores. */
export const FINE_DOCUMENTS_BUDGET_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_TOKENS = 32_000;

export interface ScheduleProposalResult extends ScheduleProposalRun {
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
}

/**
 * Agente tasador, primer momento: lee las normas del conjunto (y, si se pide,
 * las de una asamblea) y propone las reglas de tasación con citas. No calcula
 * valores ni confirma nada.
 */
@Injectable()
export class FineScheduleAgent {
  constructor(
    private readonly context: AgentContextComposer,
    private readonly llm: LlmProvider,
  ) {}

  async propose(
    tenantId: string,
    assemblyId: string | null,
  ): Promise<ScheduleProposalResult> {
    const scope = assemblyId ? 'ASSEMBLY' : 'TENANT';
    const { layers } = await this.context.compose({
      tenantId,
      process: assemblyId
        ? { kind: ASSEMBLY_CONTEXT_KIND, referenceId: assemblyId }
        : undefined,
    });
    const documents = await preparePromptDocuments(
      labelDocuments(layers),
      FINE_DOCUMENTS_BUDGET_BYTES,
    );
    const sources = documents.map(({ source }) => source);

    const result = await this.llm.generateStructured({
      system: FINE_SCHEDULE_SYSTEM_PROMPT,
      content: buildFineScheduleContent(documents, scope),
      schema: FINE_SCHEDULE_PROPOSAL_SCHEMA,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });

    return {
      proposal: verifyScheduleProposal(
        parseFineScheduleProposal(result.output),
        sources,
        scope,
      ),
      sources,
      provider: result.provider,
      model: result.model,
      usage: result.usage,
    };
  }
}
