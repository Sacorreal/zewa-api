import { formatAssemblyCode } from './assembly-code';

describe('formatAssemblyCode', () => {
  it('usa el año de la fecha y rellena el consecutivo', () => {
    expect(formatAssemblyCode('2026-03-15', 1)).toBe('ASM-2026-001');
    expect(formatAssemblyCode('2026-03-15', 42)).toBe('ASM-2026-042');
  });

  it('no recorta consecutivos de más de tres cifras', () => {
    expect(formatAssemblyCode('2027-01-02', 1234)).toBe('ASM-2027-1234');
  });
});
