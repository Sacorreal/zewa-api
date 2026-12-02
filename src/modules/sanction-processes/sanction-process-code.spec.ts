import { SanctionProcessType } from './entities/sanction-process.entity';
import {
  formatSanctionProcessCode,
  propertySegment,
  sanctionYear,
} from './sanction-process-code';

describe('sanction-process-code', () => {
  it('arma el código con sigla, tipo, inmueble, año y consecutivo', () => {
    expect(
      formatSanctionProcessCode({
        tenantCode: 'NDP',
        type: SanctionProcessType.Coexistence,
        property: { section: '2', unit: '1301' },
        year: 2026,
        number: 1,
      }),
    ).toBe('NDP-PSC-21301-2026-1');
    expect(
      formatSanctionProcessCode({
        tenantCode: 'NDP',
        type: SanctionProcessType.AssemblyParticipation,
        property: { section: '2', unit: '303' },
        year: 2026,
        number: 12,
      }),
    ).toBe('NDP-IPA-2303-2026-12');
  });

  it('sin agrupación usa solo la unidad', () => {
    expect(propertySegment({ section: null, unit: 'casa 12' })).toBe('CASA12');
  });

  it('concatena agrupación y unidad sin espacios ni separadores', () => {
    expect(propertySegment({ section: 'B', unit: '10-2' })).toBe('B102');
    expect(propertySegment({ section: 'Torre a', unit: '301' })).toBe(
      'TORREA301',
    );
  });

  it('usa el año calendario de Colombia', () => {
    expect(sanctionYear(new Date('2027-01-01T03:00:00Z'))).toBe(2026);
    expect(sanctionYear(new Date('2027-01-01T05:00:00Z'))).toBe(2027);
  });
});
