import type { LlmStructuredRequest } from '../contracts/llm.types';
import { LlmInvalidOutputError, LlmRefusalError } from '../llm.errors';
import {
  OpenAiLlmProvider,
  type OpenAiResponsesClient,
} from './openai-llm.provider';

const request: LlmStructuredRequest = {
  system: 'Eres un analista.',
  content: [
    { type: 'text', text: 'Hola' },
    { type: 'pdf', fileName: 'acta.pdf', data: Buffer.from('pdf') },
    {
      type: 'image',
      fileName: 'foto.jpg',
      mediaType: 'image/jpeg',
      data: Buffer.from('jpg'),
    },
  ],
  schema: { name: 'concepto', jsonSchema: { type: 'object' } },
  maxOutputTokens: 1000,
};

const response = (overrides: Record<string, unknown> = {}) => ({
  model: 'gpt-test',
  status: 'completed',
  incomplete_details: null,
  output: [
    {
      type: 'message',
      content: [{ type: 'output_text', text: '{"ok":true}' }],
    },
  ],
  output_text: '{"ok":true}',
  usage: { input_tokens: 7, output_tokens: 3 },
  ...overrides,
});

function clientReturning(result: unknown) {
  const create = jest.fn().mockResolvedValue(result);
  const client = { responses: { create } } as unknown as OpenAiResponsesClient;
  return { client, create };
}

describe('OpenAiLlmProvider', () => {
  it('envía archivos como data URL y pide JSON estricto', async () => {
    const { client, create } = clientReturning(response());

    const result = await new OpenAiLlmProvider(
      client,
      'gpt-test',
    ).generateStructured(request);

    expect(result).toEqual({
      output: { ok: true },
      provider: 'openai',
      model: 'gpt-test',
      usage: { inputTokens: 7, outputTokens: 3 },
    });
    expect(create).toHaveBeenCalledWith({
      model: 'gpt-test',
      instructions: 'Eres un analista.',
      max_output_tokens: 1000,
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Hola' },
            {
              type: 'input_file',
              filename: 'acta.pdf',
              file_data: `data:application/pdf;base64,${Buffer.from('pdf').toString('base64')}`,
            },
            {
              type: 'input_image',
              detail: 'auto',
              image_url: `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}`,
            },
          ],
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'concepto',
          schema: { type: 'object' },
          strict: true,
        },
      },
    });
  });

  it('convierte el rechazo del modelo en LlmRefusalError', async () => {
    const { client } = clientReturning(
      response({
        output: [
          {
            type: 'message',
            content: [{ type: 'refusal', refusal: 'No puedo ayudar.' }],
          },
        ],
        output_text: '',
      }),
    );

    await expect(
      new OpenAiLlmProvider(client, 'm').generateStructured(request),
    ).rejects.toThrow(LlmRefusalError);
  });

  it('rechaza una respuesta incompleta', async () => {
    const { client } = clientReturning(
      response({
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
      }),
    );

    await expect(
      new OpenAiLlmProvider(client, 'm').generateStructured(request),
    ).rejects.toThrow(LlmInvalidOutputError);
  });
});
