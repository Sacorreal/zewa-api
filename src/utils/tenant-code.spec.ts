import { normalizeTenantCode, TENANT_CODE_PATTERN } from './tenant-code';

describe('tenant-code', () => {
  it('normaliza a mayúsculas sin espacios externos', () => {
    expect(normalizeTenantCode('  ndp1 ')).toBe('NDP1');
  });

  it.each(['NDP', 'AB', 'CONJ123456'])('acepta %s', (code) => {
    expect(TENANT_CODE_PATTERN.test(code)).toBe(true);
  });

  it.each(['N', 'ND P', 'ND-P', 'CONJUNTO12345', 'ndp'])(
    'rechaza %s',
    (code) => {
      expect(TENANT_CODE_PATTERN.test(code)).toBe(false);
    },
  );
});
