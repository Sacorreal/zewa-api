import type { EnvReader } from '../../config/env-reader';
import { LlmProvider } from '../contracts/llm-provider';
import type { LlmOptions, LlmProviderName } from '../contracts/llm.types';
import { createAnthropicLlmProvider } from './anthropic-llm.provider';
import { createOpenAiLlmProvider } from './openai-llm.provider';
import { UnconfiguredLlmProvider } from './unconfigured-llm.provider';

/** Cada proveedor lee sus propias credenciales. */
type LlmProviderFactory = (read: EnvReader, options: LlmOptions) => LlmProvider;

/**
 * Para agregar un proveedor (p. ej. Gemini): implementar `LlmProvider`,
 * registrarlo aquí y en `LLM_PROVIDER_NAMES`.
 */
const LLM_PROVIDER_FACTORIES: Record<LlmProviderName, LlmProviderFactory> = {
  anthropic: createAnthropicLlmProvider,
  openai: createOpenAiLlmProvider,
};

export function createLlmProvider(
  options: LlmOptions,
  read: EnvReader,
): LlmProvider {
  if (!options.provider) return new UnconfiguredLlmProvider();
  return LLM_PROVIDER_FACTORIES[options.provider](read, options);
}
