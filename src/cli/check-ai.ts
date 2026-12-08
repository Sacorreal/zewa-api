import type { EnvReader } from '../shared/config/env-reader';
import {
  LLM_API_KEY_VARIABLES,
  type LlmOptions,
  type LlmOutputSchema,
  type LlmStructuredResult,
} from '../shared/ai/contracts/llm.types';
import { buildLlmOptions } from '../shared/ai/llm.config';
import { createLlmProvider } from '../shared/ai/providers/llm-provider.factory';
import { loadCliEnvironment } from './cli-environment';

/**
 * Verifica la configuración de IA del ambiente con una petición mínima real,
 * por el mismo camino que usa el API (`buildLlmOptions` → `createLlmProvider`):
 *   pnpm ai:check            # .env.local
 *   pnpm ai:check:develop    # .env.develop (requiere pnpm build)
 *   pnpm ai:check:prod       # .env.production (requiere pnpm build)
 */
const ECHO = 'ZEWA';
const MAX_OUTPUT_TOKENS = 2_000;

const CONNECTIVITY_SCHEMA: LlmOutputSchema = {
  name: 'connectivity_check',
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['echo'],
    properties: { echo: { type: 'string' } },
  },
};

const readEnv: EnvReader = (key) => process.env[key];

/** Nunca muestra la clave: solo si existe, su longitud y sus últimos caracteres. */
function describeSecret(value: string | undefined): string {
  if (!value) return 'NO definida';
  return `definida (${value.length} caracteres, termina en …${value.slice(-4)})`;
}

function printConfiguration(options: LlmOptions): void {
  console.log(
    `Ambiente (NODE_ENV): ${process.env.NODE_ENV ?? '(sin definir)'}`,
  );
  console.log(
    `Proveedor (AI_PROVIDER): ${options.provider ?? '(sin definir)'}`,
  );
  console.log(
    `Modelo (AI_MODEL): ${options.model ?? '(por defecto del proveedor)'}`,
  );
  console.log(`Tiempo máximo: ${options.requestTimeoutMs} ms`);
  if (options.provider) {
    const keyVariable = LLM_API_KEY_VARIABLES[options.provider];
    console.log(`${keyVariable}: ${describeSecret(process.env[keyVariable])}`);
  }
}

function assertEcho(result: LlmStructuredResult): void {
  const echo = (result.output as { echo?: unknown } | null)?.echo;
  if (echo !== ECHO) {
    throw new Error(
      `El modelo respondió, pero no lo esperado (echo=${JSON.stringify(echo)}).`,
    );
  }
}

async function main(): Promise<void> {
  loadCliEnvironment();
  const options = buildLlmOptions(readEnv);
  printConfiguration(options);

  if (!options.provider) {
    throw new Error('La IA no está configurada: define AI_PROVIDER.');
  }

  const provider = createLlmProvider(options, readEnv);
  const startedAt = Date.now();
  const result = await provider.generateStructured({
    system: 'Prueba de conectividad. Responde exactamente lo que se pide.',
    content: [{ type: 'text', text: `Devuelve echo="${ECHO}".` }],
    schema: CONNECTIVITY_SCHEMA,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  });
  assertEcho(result);

  console.log(
    `OK: ${result.provider} respondió con ${result.model} en ${Date.now() - startedAt} ms ` +
      `(${result.usage.inputTokens} tokens de entrada, ${result.usage.outputTokens} de salida).`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`FALLÓ: ${message}`);
  process.exitCode = 1;
});
