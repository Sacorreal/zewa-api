import { unusableReason } from './password-reset-rules';

const NOW = new Date('2026-11-25T12:00:00Z');
const LATER = new Date('2026-11-25T12:30:00Z');
const EARLIER = new Date('2026-11-25T11:30:00Z');

const usable = { usedAt: null, revokedAt: null, expiresAt: LATER };

describe('unusableReason (recuperación de contraseña)', () => {
  it('acepta un enlace vigente, sin usar ni revocar', () => {
    expect(unusableReason(usable, NOW)).toBeNull();
  });

  it('rechaza un enlace ya usado aunque siga vigente', () => {
    expect(unusableReason({ ...usable, usedAt: EARLIER }, NOW)).toBe('USED');
  });

  it('rechaza un enlace reemplazado por otro', () => {
    expect(unusableReason({ ...usable, revokedAt: EARLIER }, NOW)).toBe(
      'REVOKED',
    );
  });

  it('rechaza un enlace vencido', () => {
    expect(unusableReason({ ...usable, expiresAt: NOW }, NOW)).toBe('EXPIRED');
  });
});
