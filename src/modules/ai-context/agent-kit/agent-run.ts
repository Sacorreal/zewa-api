import { ConflictException } from '@nestjs/common';
import {
  LlmInvalidOutputError,
  LlmRefusalError,
  LlmRequestError,
  LlmUnavailableError,
} from '../../../shared/ai';

/** `RUNNING` mientras el agente trabaja; los demás estados son definitivos. */
export enum AgentRunStatus {
  Running = 'RUNNING',
  Completed = 'COMPLETED',
  Failed = 'FAILED',
}

/**
 * Una ejecución que sigue `RUNNING` pasado este tiempo quedó huérfana (p. ej.
 * reinicio del servidor): se muestra y se trata como fallida.
 */
export const STALE_RUN_MS = 30 * 60 * 1000;

export const UNEXPECTED_RUN_FAILURE = 'Error inesperado al ejecutar el agente.';

interface RunRecord {
  status: string;
  createdAt: Date;
}

export const isStaleRun = (run: RunRecord, now = new Date()): boolean =>
  run.status === (AgentRunStatus.Running as string) &&
  now.getTime() - run.createdAt.getTime() > STALE_RUN_MS;

export const staleRunCutoff = (now = Date.now()): Date =>
  new Date(now - STALE_RUN_MS);

/** Fallos conocidos cuyo mensaje es seguro mostrar al usuario. */
const REPORTABLE_ERRORS = [
  LlmUnavailableError,
  LlmRequestError,
  LlmRefusalError,
  LlmInvalidOutputError,
  ConflictException,
];

export const failureReasonOf = (
  error: unknown,
  fallback = UNEXPECTED_RUN_FAILURE,
): string =>
  REPORTABLE_ERRORS.some((type) => error instanceof type)
    ? (error as Error).message
    : fallback;
