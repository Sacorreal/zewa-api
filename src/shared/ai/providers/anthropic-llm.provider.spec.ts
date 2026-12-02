import Anthropic from '@anthropic-ai/sdk';
import type { LlmStructuredRequest } from '../contracts/llm.types';
import {
  LlmInvalidOutputError,
  LlmRefusalError,
  LlmRequestError,
} from '../llm.errors';
import {
  AnthropicLlmProvider,
  type AnthropicMessagesClient,
} from './anthropic-llm.provider';

const request: LlmStructuredRequest = {
  system: 'Eres un analista.',
  content: [
    { type: 'text', text: 'Hola' },
    { type: 'pdf', fileName: 'acta.pdf', data: Buffer.from('pdf') },
    {
      type: 'image',
      fileName: 'foto.png',
      mediaType: 'image/png',
      data: Buffer.from('png'),
    },
  ],
  schema: { name: 'concepto', jsonSchema: { type: 'object' } },
  maxOutputTokens: 1000,
};

const message = (overrides: Record<string, unknown> = {}) => ({
  model: 'claude-opus-5-5',
  stop_reason: 'end_turn',
  stop_details: null,
  content: [
    { type: 'thinking', thinking: '' },
    { type: 'text', text: '{"ok":true}' },
  ],
  usage: { input_tokens: 10, output_tokens: 5 },
  ...overrides,
});

function clientReturning(result: Promise<unknown>) {
  const stream = jest.fn().mockReturnValue({ finalMessage: () => result });
  const client = {
    beta: { messages: { stream } },
  } as unknown as AnthropicMessagesClient;
  return { client, stream };
}

describe('AnthropicLlmProvider', () => {
  it('envía documentos nativos y pide salida estructurada', async () => {
    const { client, stream } = clientReturning(Promise.resolve(message()));

    const result = await new AnthropicLlmProvider(
      client,
      'claude-opus-5-5',
    ).generateStructured(request);

    expect(result).toEqual({
      output: { ok: true },
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      usage: { inputTokens: 10, outputTokens: 5 },
    });
    expect(stream).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'claude-opus-5-5',
        system: 'Eres un analista.',
        max_tokens: 1000,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: 'high',
          format: { type: 'json_schema', schema: { type: 'object' } },
        },
        fallbacks: 'default',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Hola' },
              {
                type: 'document',
                title: 'acta.pdf',
                source: {
                  type: 'base64',
                  media_type: 'application/pdf',
                  data: Buffer.from('pdf').toString('base64'),
                },
              },
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/png',
                  data: Buffer.from('png').toString('base64'),
                },
              },
            ],
          },
        ],
      }),
    );
  });

  it('convierte el rechazo del modelo en LlmRefusalError', async () => {
    const { client } = clientReturning(
      Promise.resolve(
        message({
          stop_reason: 'refusal',
          stop_details: { category: 'general_harms', explanation: null },
        }),
      ),
    );

    await expect(
      new AnthropicLlmProvider(client, 'm').generateStructured(request),
    ).rejects.toThrow(LlmRefusalError);
  });

  it('rechaza una respuesta cortada por longitud', async () => {
    const { client } = clientReturning(
      Promise.resolve(message({ stop_reason: 'max_tokens' })),
    );

    await expect(
      new AnthropicLlmProvider(client, 'm').generateStructured(request),
    ).rejects.toThrow(LlmInvalidOutputError);
  });

  it('convierte los errores del API en LlmRequestError', async () => {
    const { client } = clientReturning(
      Promise.reject(
        new Anthropic.APIError(529, undefined, 'Overloaded', new Headers()),
      ),
    );

    await expect(
      new AnthropicLlmProvider(client, 'm').generateStructured(request),
    ).rejects.toThrow(LlmRequestError);
  });
});
