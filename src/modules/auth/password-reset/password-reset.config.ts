import {
  type EnvReader,
  readOptional,
} from '../../../shared/config/env-reader';

export const PASSWORD_RESET_OPTIONS = Symbol('PASSWORD_RESET_OPTIONS');

export interface PasswordResetOptions {
  ttlMinutes: number;
  /** Espera mínima entre dos correos de recuperación para el mismo usuario. */
  resendCooldownSeconds: number;
}

export const PASSWORD_RESET_DEFAULTS = {
  ttlMinutes: 30,
  resendCooldownSeconds: 120,
} as const;

export function buildPasswordResetOptions(
  read: EnvReader,
): PasswordResetOptions {
  return {
    ttlMinutes: Number(
      readOptional(read, 'PASSWORD_RESET_TTL_MINUTES') ??
        PASSWORD_RESET_DEFAULTS.ttlMinutes,
    ),
    resendCooldownSeconds: PASSWORD_RESET_DEFAULTS.resendCooldownSeconds,
  };
}
