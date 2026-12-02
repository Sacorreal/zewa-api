import { LlmProvider } from '../contracts/llm-provider';
import type { LlmStructuredResult } from '../contracts/llm.types';
import { LlmUnavailableError } from '../llm.errors';

/** Ambiente sin `AI_PROVIDER`: la API arranca, pero toda petición a la IA falla con 503. */
export class UnconfiguredLlmProvider extends LlmProvider {
  generateStructured(): Promise<LlmStructuredResult> {
    return Promise.reject(new LlmUnavailableError());
  }
}
