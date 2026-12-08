import Anthropic from '@anthropic-ai/sdk';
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

const PROVIDER_NAME = 'anthropic';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
/** Ante un rechazo de los clasificadores, el servidor reintenta con su modelo de respaldo. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** Subconjunto del SDK que usa el adaptador; permite sustituirlo en pruebas. */
export type AnthropicMessagesClient = {
  beta: { messages: Pick<Anthropic['beta']['messages'], 'stream'> };
};

type ContentBlock = Anthropic.Beta.Messages.BetaContentBlockParam;

const toBlock = (part: LlmContentPart): ContentBlock => {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'pdf':
      return {
        type: 'document',
        title: part.fileName,
        source: {
          type: 'base64',
          media_type: 'application/pdf',
          data: part.data.toString('base64'),
        },
      };
    case 'image':
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: part.mediaType,
          data: part.data.toString('base64'),
        },
      };
  }
};

/** Implementación de `LlmProvider` sobre Claude. Único punto que conoce el SDK. */
export class AnthropicLlmProvider extends LlmProvider {
  constructor(
    private readonly client: AnthropicMessagesClient,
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
    const message = await this.send({
      model: this.model,
      max_tokens: maxOutputTokens,
      system,
      thinking: { type: 'adaptive' },
      output_config: {
        effort: 'high',
        format: { type: 'json_schema', schema: schema.jsonSchema },
      },
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      messages: [{ role: 'user', content: content.map(toBlock) }],
    });

    if (message.stop_reason === 'refusal') {
      throw new LlmRefusalError(
        PROVIDER_NAME,
        message.stop_details?.explanation ?? message.stop_details?.category,
      );
    }
    if (message.stop_reason === 'max_tokens') {
      throw new LlmInvalidOutputError('la respuesta se cortó por longitud');
    }
    const text = message.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('');

    return {
      output: parseJsonOutput(text),
      provider: PROVIDER_NAME,
      model: message.model,
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
      },
    };
  }

  /** Streaming: evita los cortes por tiempo de las respuestas largas. */
  private async send(
    params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
  ) {
    try {
      return await this.client.beta.messages.stream(params).finalMessage();
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        throw new LlmRequestError(
          PROVIDER_NAME,
          `${error.status ?? 'sin estado'} ${error.message}`,
        );
      }
      throw error;
    }
  }
}

export function createAnthropicLlmProvider(
  read: EnvReader,
  options: LlmOptions,
): AnthropicLlmProvider {
  const client = new Anthropic({
    apiKey: readRequired(read, LLM_API_KEY_VARIABLES.anthropic),
    timeout: options.requestTimeoutMs,
  });
  return new AnthropicLlmProvider(
    client,
    options.model ?? DEFAULT_ANTHROPIC_MODEL,
  );
}
