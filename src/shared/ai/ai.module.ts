import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvReader } from '../config/env-reader';
import { LlmProvider } from './contracts/llm-provider';
import type { LlmOptions } from './contracts/llm.types';
import { buildLlmOptions } from './llm.config';
import { LLM_OPTIONS } from './llm.tokens';
import { createLlmProvider } from './providers/llm-provider.factory';

const envReaderFrom =
  (config: ConfigService): EnvReader =>
  (key) =>
    config.get<unknown>(key);

/**
 * Acceso al modelo de lenguaje. Los agentes inyectan `LlmProvider` y nunca
 * conocen el SDK: el proveedor se elige con `AI_PROVIDER`.
 */
@Global()
@Module({
  providers: [
    {
      provide: LLM_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): LlmOptions =>
        buildLlmOptions(envReaderFrom(config)),
    },
    {
      provide: LlmProvider,
      inject: [LLM_OPTIONS, ConfigService],
      useFactory: (options: LlmOptions, config: ConfigService) =>
        createLlmProvider(options, envReaderFrom(config)),
    },
  ],
  exports: [LlmProvider, LLM_OPTIONS],
})
export class AiModule {}
