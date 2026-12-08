export const LLM_PROVIDER_NAMES = ['anthropic', 'openai'] as const;

export type LlmProviderName = (typeof LLM_PROVIDER_NAMES)[number];

/** Variable de entorno con la clave de API de cada proveedor. */
export const LLM_API_KEY_VARIABLES: Record<LlmProviderName, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
};

export function isLlmProviderName(value: string): value is LlmProviderName {
  return (LLM_PROVIDER_NAMES as readonly string[]).includes(value);
}

/** Bloque de entrada para el modelo, independiente del proveedor. */
export type LlmContentPart =
  | { type: 'text'; text: string }
  | { type: 'pdf'; fileName: string; data: Buffer }
  | {
      type: 'image';
      fileName: string;
      mediaType: LlmImageMediaType;
      data: Buffer;
    };

export const LLM_IMAGE_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type LlmImageMediaType = (typeof LLM_IMAGE_MEDIA_TYPES)[number];

/** Esquema JSON de la respuesta, compatible con el modo estricto de todos los proveedores. */
export interface LlmOutputSchema {
  name: string;
  jsonSchema: Record<string, unknown>;
}

export interface LlmStructuredRequest {
  /** Instrucciones de sistema (rol, reglas, formato). */
  system: string;
  /** Contenido del caso: textos y documentos, en orden. */
  content: LlmContentPart[];
  schema: LlmOutputSchema;
  maxOutputTokens: number;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmStructuredResult {
  /** JSON ya parseado; quien lo pide lo valida contra su esquema. */
  output: unknown;
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
}

/** Opciones comunes de la capa. Las credenciales las lee cada proveedor. */
export interface LlmOptions {
  /** `null`: la IA no está configurada en este ambiente. */
  provider: LlmProviderName | null;
  model: string | null;
  requestTimeoutMs: number;
}
