import { type EnvReader, readOptional } from '../config/env-reader';
import {
  isLlmProviderName,
  LLM_PROVIDER_NAMES,
  type LlmOptions,
  type LlmProviderName,
} from './contracts/llm.types';

const DEFAULT_REQUEST_TIMEOUT_MS = 600_000;

function readProvider(read: EnvReader): LlmProviderName | null {
  const provider = readOptional(read, 'AI_PROVIDER');
  if (provider === undefined) return null;
  if (!isLlmProviderName(provider)) {
    throw new Error(
      `AI_PROVIDER debe ser uno de: ${LLM_PROVIDER_NAMES.join(', ')}.`,
    );
  }
  return provider;
}

export function buildLlmOptions(read: EnvReader): LlmOptions {
  const timeout = readOptional(read, 'AI_REQUEST_TIMEOUT_MS');
  return {
    provider: readProvider(read),
    model: readOptional(read, 'AI_MODEL') ?? null,
    requestTimeoutMs: timeout ? Number(timeout) : DEFAULT_REQUEST_TIMEOUT_MS,
  };
}
