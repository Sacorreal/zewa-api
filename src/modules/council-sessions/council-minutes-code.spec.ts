import { formatCouncilMinutesCode } from './council-minutes-code';

describe('formatCouncilMinutesCode', () => {
  it('rellena el consecutivo a tres dígitos', () => {
    expect(formatCouncilMinutesCode({ year: 2026, number: 7 })).toBe(
      'ACTA-CA-2026-007',
    );
    expect(formatCouncilMinutesCode({ year: 2026, number: 1 })).toBe(
      'ACTA-CA-2026-001',
    );
  });

  it('no trunca los consecutivos de más de tres dígitos', () => {
    expect(formatCouncilMinutesCode({ year: 2027, number: 1234 })).toBe(
      'ACTA-CA-2027-1234',
    );
  });
});
