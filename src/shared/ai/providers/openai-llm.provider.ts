import OpenAI from 'openai';
import { type EnvReader, readRequired } from '../../config/env-reader';
import { LlmProvider } from '../contracts/llm-provider';
import {
  LLM_API_KEY_VARIABLES,
  type LlmContentPart,
  type LlmOptions,
  type LlmStructuredRequest,
  type LlmStructuredResult,
} from '../contracts/llm.types';
import {
  LlmInvalidOutputError,
  LlmRefusalError,
  LlmRequestError,
} from '../llm.errors';
import { parseJsonOutput } from './parse-json-output';

const PROVIDER_NAME = 'openai';

/** Subconjunto del SDK que usa el adaptador; permite sustituirlo en pruebas. */
export type OpenAiResponsesClient = {
  responses: Pick<OpenAI['responses'], 'create'>;
};

type InputContent = OpenAI.Responses.ResponseInputContent;

const dataUrl = (mediaType: string, data: Buffer): string =>
  `data:${mediaType};base64,${data.toString('base64')}`;

const toInput = (part: LlmContentPart): InputContent => {
  switch (part.type) {
    case 'text':
      return { type: 'input_text', text: part.text };
    case 'pdf':
      return {
        type: 'input_file',
        filename: part.fileName,
        file_data: dataUrl('application/pdf', part.data),
      };
    case 'image':
      return {
        type: 'input_image',
        detail: 'auto',
        image_url: dataUrl(part.mediaType, part.data),
      };
  }
};

const refusalOf = (response: OpenAI.Responses.Response): string | null => {
  for (const item of response.output) {
    if (item.type !== 'message') continue;
    for (const content of item.content) {
      if (content.type === 'refusal') return content.refusal;
    }
  }
  return null;
};

/** Implementación de `LlmProvider` sobre la Responses API de OpenAI. */
export class OpenAiLlmProvider extends LlmProvider {
  constructor(
    private readonly client: OpenAiResponsesClient,
    private readonly model: string,
  ) {
    super();
  }

  async generateStructured({
    system,
    content,
    schema,
    maxOutputTokens,
  }: LlmStructuredRequest): Promise<LlmStructuredResult> {
    const response = await this.send({
      model: this.model,
      instructions: system,
      max_output_tokens: maxOutputTokens,
      input: [{ role: 'user', content: content.map(toInput) }],
      text: {
        format: {
          type: 'json_schema',
          name: schema.name,
          schema: schema.jsonSchema,
          strict: true,
        },
      },
    });

    const refusal = refusalOf(response);
    if (refusal !== null) throw new LlmRefusalError(PROVIDER_NAME, refusal);
    if (response.status === 'incomplete') {
      throw new LlmInvalidOutputError(
        `respuesta incompleta (${response.incomplete_details?.reason ?? 'sin motivo'})`,
      );
    }

    return {
      output: parseJsonOutput(response.output_text),
      provider: PROVIDER_NAME,
      model: response.model,
      usage: {
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
      },
    };
  }

  private async send(
    params: OpenAI.Responses.ResponseCreateParamsNonStreaming,
  ): Promise<OpenAI.Responses.Response> {
    try {
      return await this.client.responses.create(params);
    } catch (error) {
      if (error instanceof OpenAI.APIError) {
        throw new LlmRequestError(
          PROVIDER_NAME,
          `${error.status ?? 'sin estado'} ${error.message}`,
        );
      }
      throw error;
    }
  }
}

export function createOpenAiLlmProvider(
  read: EnvReader,
  options: LlmOptions,
): OpenAiLlmProvider {
  if (!options.model) {
    throw new Error('AI_MODEL es obligatoria cuando AI_PROVIDER=openai.');
  }
  const client = new OpenAI({
    apiKey: readRequired(read, LLM_API_KEY_VARIABLES.openai),
    timeout: options.requestTimeoutMs,
  });
  return new OpenAiLlmProvider(client, options.model);
}
