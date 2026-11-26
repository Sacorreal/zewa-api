import type { PasswordResetToken } from './entities/password-reset-token.entity';

export type PasswordResetUnusableReason = 'USED' | 'REVOKED' | 'EXPIRED';

export const PASSWORD_RESET_UNUSABLE_MESSAGES: Record<
  PasswordResetUnusableReason | 'NOT_FOUND',
  string
> = {
  NOT_FOUND: 'El enlace para restablecer la contraseña no es válido.',
  USED: 'Este enlace ya fue utilizado. Si necesitas cambiar tu contraseña otra vez, solicita uno nuevo.',
  REVOKED:
    'Este enlace fue reemplazado por uno más reciente. Revisa tu correo o solicita uno nuevo.',
  EXPIRED:
    'Este enlace expiró. Solicita uno nuevo para restablecer tu contraseña.',
};

/** Regla única de uso: un enlace de recuperación sirve una sola vez y antes de expirar. */
export function unusableReason(
  token: Pick<PasswordResetToken, 'usedAt' | 'revokedAt' | 'expiresAt'>,
  now: Date = new Date(),
): PasswordResetUnusableReason | null {
  if (token.usedAt) return 'USED';
  if (token.revokedAt) return 'REVOKED';
  if (token.expiresAt <= now) return 'EXPIRED';
  return null;
}
