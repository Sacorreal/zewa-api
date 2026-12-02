import type { LlmStructuredRequest, LlmStructuredResult } from './llm.types';

/**
 * Puerto hacia el modelo de lenguaje. Los agentes solo conocen esta clase:
 * cambiar de proveedor (Anthropic, OpenAI...) = otra implementación.
 */
export abstract class LlmProvider {
  /** Genera una respuesta JSON que cumple `request.schema`. */
  abstract generateStructured(
    request: LlmStructuredRequest,
  ): Promise<LlmStructuredResult>;
}
