import type { LlmOptions } from '../contracts/llm.types';
import { LlmUnavailableError } from '../llm.errors';
import { buildLlmOptions } from '../llm.config';
import { AnthropicLlmProvider } from './anthropic-llm.provider';
import { createLlmProvider } from './llm-provider.factory';
import { OpenAiLlmProvider } from './openai-llm.provider';
import { UnconfiguredLlmProvider } from './unconfigured-llm.provider';

const options = (overrides: Partial<LlmOptions>): LlmOptions => ({
  provider: null,
  model: null,
  requestTimeoutMs: 1000,
  ...overrides,
});
const env =
  (values: Record<string, string>) =>
  (key: string): unknown =>
    values[key];

describe('createLlmProvider', () => {
  it('sin proveedor configurado, toda petición falla con LlmUnavailableError', async () => {
    const provider = createLlmProvider(options({}), env({}));

    expect(provider).toBeInstanceOf(UnconfiguredLlmProvider);
    await expect(
      provider.generateStructured({
        system: '',
        content: [],
        schema: { name: 'x', jsonSchema: {} },
        maxOutputTokens: 10,
      }),
    ).rejects.toThrow(LlmUnavailableError);
  });

  it('exige ANTHROPIC_API_KEY para Anthropic', () => {
    expect(() =>
      createLlmProvider(options({ provider: 'anthropic' }), env({})),
    ).toThrow('ANTHROPIC_API_KEY');
  });

  it('crea el proveedor de Anthropic con su clave', () => {
    expect(
      createLlmProvider(
        options({ provider: 'anthropic' }),
        env({ ANTHROPIC_API_KEY: 'sk-ant-test' }),
      ),
    ).toBeInstanceOf(AnthropicLlmProvider);
  });

  it('exige modelo y OPENAI_API_KEY para OpenAI', () => {
    expect(() =>
      createLlmProvider(
        options({ provider: 'openai' }),
        env({ OPENAI_API_KEY: 'sk-test' }),
      ),
    ).toThrow('AI_MODEL');
    expect(() =>
      createLlmProvider(options({ provider: 'openai', model: 'm' }), env({})),
    ).toThrow('OPENAI_API_KEY');
    expect(
      createLlmProvider(
        options({ provider: 'openai', model: 'm' }),
        env({ OPENAI_API_KEY: 'sk-test' }),
      ),
    ).toBeInstanceOf(OpenAiLlmProvider);
  });
});

describe('buildLlmOptions', () => {
  it('lee proveedor, modelo y tiempo máximo', () => {
    expect(
      buildLlmOptions(
        env({
          AI_PROVIDER: 'openai',
          AI_MODEL: 'modelo',
          AI_REQUEST_TIMEOUT_MS: '5000',
        }),
      ),
    ).toEqual({ provider: 'openai', model: 'modelo', requestTimeoutMs: 5000 });
  });

  it('sin AI_PROVIDER, la IA queda sin configurar', () => {
    expect(buildLlmOptions(env({})).provider).toBeNull();
  });

  it('rechaza un proveedor desconocido', () => {
    expect(() => buildLlmOptions(env({ AI_PROVIDER: 'otro' }))).toThrow(
      'AI_PROVIDER',
    );
  });
});
