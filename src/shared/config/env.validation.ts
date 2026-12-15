import { Type, plainToInstance } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  IsUrl,
  MinLength,
  ValidateIf,
  ValidationError,
  validateSync,
} from 'class-validator';
import {
  DEFAULT_EMAIL_PROVIDER,
  EMAIL_PROVIDER_NAMES,
  type EmailProviderName,
} from '../notifications/email/contracts/email.types';
import {
  LLM_PROVIDER_NAMES,
  type LlmProviderName,
} from '../ai/contracts/llm.types';
import { NodeEnv, usesHostConnection } from './environment';

const usesHostDb = (env: EnvironmentVariables) =>
  usesHostConnection(env.NODE_ENV);
/** En local y pruebas, DATABASE_URL reemplaza host, usuario y clave. */
const usesHostCredentials = (env: EnvironmentVariables) =>
  usesHostDb(env) && !env.DATABASE_URL;
/** Con host, o en pruebas, donde DB_NAME fija la base aunque haya DATABASE_URL. */
const requiresDbName = (env: EnvironmentVariables) =>
  usesHostCredentials(env) || env.NODE_ENV === NodeEnv.Test;
/** HS256 exige un secreto de al menos 256 bits. */
const MIN_JWT_SECRET_LENGTH = 32;

const isRemote = (env: EnvironmentVariables) => !usesHostDb(env);
const usesResend = (env: EnvironmentVariables) =>
  (env.EMAIL_PROVIDER ?? DEFAULT_EMAIL_PROVIDER) === 'resend';
const usesAiProvider =
  (provider: LlmProviderName) => (env: EnvironmentVariables) =>
    env.AI_PROVIDER === provider;

/**
 * Catálogo único de variables de entorno. Si falta una requerida para el
 * NODE_ENV activo, el proceso no arranca.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  PORT?: number;

  @ValidateIf(usesHostCredentials)
  @IsString()
  @IsNotEmpty()
  DB_HOST?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  DB_PORT?: number;

  @ValidateIf(usesHostCredentials)
  @IsString()
  @IsNotEmpty()
  DB_USERNAME?: string;

  @ValidateIf(usesHostCredentials)
  @IsString()
  @IsNotEmpty()
  DB_PASSWORD?: string;

  @ValidateIf(requiresDbName)
  @IsString()
  @IsNotEmpty()
  DB_NAME?: string;

  @ValidateIf(isRemote)
  @IsString()
  @IsNotEmpty()
  DATABASE_URL?: string;

  @IsOptional()
  @IsString()
  DB_SSL_CA?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  DB_SSL_REJECT_UNAUTHORIZED?: string;

  @IsOptional()
  @IsString()
  DB_SSL_CERT_HOSTNAME?: string;

  @ValidateIf(isRemote)
  @IsString()
  @IsNotEmpty()
  CORS_ORIGINS?: string;

  @IsUrl({ require_tld: false })
  SPACES_ENDPOINT: string;

  @IsString()
  @IsNotEmpty()
  SPACES_REGION: string;

  @IsString()
  @IsNotEmpty()
  SPACES_BUCKET: string;

  @IsString()
  @IsNotEmpty()
  SPACES_ACCESS_KEY_ID: string;

  @IsString()
  @IsNotEmpty()
  SPACES_SECRET_ACCESS_KEY: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  SPACES_CDN_URL?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  SPACES_SIGNED_URL_TTL_SECONDS?: number;

  @IsOptional()
  @IsIn(EMAIL_PROVIDER_NAMES)
  EMAIL_PROVIDER?: EmailProviderName;

  @IsString()
  @IsNotEmpty()
  EMAIL_FROM: string;

  @IsOptional()
  @IsEmail()
  EMAIL_REPLY_TO?: string;

  @IsUrl({ require_tld: false })
  ENDPOINT_APP_WEB: string;

  @ValidateIf(usesResend)
  @IsString()
  @IsNotEmpty()
  RESEND_API_KEY?: string;

  @IsString()
  @MinLength(MIN_JWT_SECRET_LENGTH)
  JWT_ACCESS_SECRET: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  JWT_ACCESS_TTL_SECONDS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  REFRESH_TOKEN_TTL_SECONDS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  INVITATION_TTL_HOURS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  COUNCIL_ACCEPTANCE_TTL_HOURS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  COUNCIL_MINUTES_SIGNATURE_TTL_HOURS?: number;

  /** Firma los enlaces públicos de los expedientes sancionatorios. */
  @IsString()
  @MinLength(MIN_JWT_SECRET_LENGTH)
  SANCTION_LINK_SECRET: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  PASSWORD_RESET_TTL_MINUTES?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  AUTH_MAX_FAILED_LOGINS?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  AUTH_LOCKOUT_MINUTES?: number;

  @IsOptional()
  @IsString()
  TRUST_PROXY?: string;

  /** Sin valor, la API arranca pero los análisis con IA responden 503. */
  @IsOptional()
  @IsIn(LLM_PROVIDER_NAMES)
  AI_PROVIDER?: LlmProviderName;

  @ValidateIf(usesAiProvider('openai'))
  @IsString()
  @IsNotEmpty()
  AI_MODEL?: string;

  @ValidateIf(usesAiProvider('anthropic'))
  @IsString()
  @IsNotEmpty()
  ANTHROPIC_API_KEY?: string;

  @ValidateIf(usesAiProvider('openai'))
  @IsString()
  @IsNotEmpty()
  OPENAI_API_KEY?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  AI_REQUEST_TIMEOUT_MS?: number;
}

const describeError = (error: ValidationError): string =>
  `  - ${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`;

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config);
  const errors = validateSync(env);

  if (errors.length > 0) {
    throw new Error(
      `Variables de entorno inválidas (NODE_ENV=${String(config.NODE_ENV)}):\n${errors.map(describeError).join('\n')}`,
    );
  }

  return env;
}
