import { type EnvReader, readOptional } from '../../shared/config/env-reader';

export const COUNCIL_OPTIONS = Symbol('COUNCIL_OPTIONS');

export interface CouncilOptions {
  /** Vigencia del enlace de aceptación de un nombramiento. */
  acceptanceTtlHours: number;
}

export const COUNCIL_DEFAULTS = { acceptanceTtlHours: 168 } as const;

export function buildCouncilOptions(read: EnvReader): CouncilOptions {
  return {
    acceptanceTtlHours: Number(
      readOptional(read, 'COUNCIL_ACCEPTANCE_TTL_HOURS') ??
        COUNCIL_DEFAULTS.acceptanceTtlHours,
    ),
  };
}
