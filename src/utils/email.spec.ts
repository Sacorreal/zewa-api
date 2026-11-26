import { maskEmail, normalizeEmail } from './email';

describe('normalizeEmail', () => {
  it('quita espacios y pasa a minúsculas', () => {
    expect(normalizeEmail('  Ana@Zewa.CO ')).toBe('ana@zewa.co');
  });
});

describe('maskEmail', () => {
  it('conserva la primera y la última letra de la parte local', () => {
    expect(maskEmail('Ana.Perez@zewa.co')).toBe('a•••z@zewa.co');
  });

  it('no revela partes locales cortas', () => {
    expect(maskEmail('ab@zewa.co')).toBe('a•••@zewa.co');
  });

  it('enmascara por completo un valor sin dominio', () => {
    expect(maskEmail('sin-arroba')).toBe('•••');
  });
});
