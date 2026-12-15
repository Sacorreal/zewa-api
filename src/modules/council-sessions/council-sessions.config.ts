import { type EnvReader, readOptional } from '../../shared/config/env-reader';

export const COUNCIL_SESSIONS_OPTIONS = Symbol('COUNCIL_SESSIONS_OPTIONS');

export interface CouncilSessionsOptions {
  /** Vigencia del enlace para firmar el acta (se renueva con el reenvío). */
  signatureTtlHours: number;
}

export const COUNCIL_SESSIONS_DEFAULTS = { signatureTtlHours: 168 } as const;

export function buildCouncilSessionsOptions(
  read: EnvReader,
): CouncilSessionsOptions {
  return {
    signatureTtlHours: Number(
      readOptional(read, 'COUNCIL_MINUTES_SIGNATURE_TTL_HOURS') ??
        COUNCIL_SESSIONS_DEFAULTS.signatureTtlHours,
    ),
  };
}
