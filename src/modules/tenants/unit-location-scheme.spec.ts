import {
  DEFAULT_UNIT_LOCATION_SCHEME,
  formatUnitLocation,
  unitLocationColumnKeys,
  unitLocationSchemeError,
} from './unit-location-scheme';

const HOUSES = { sectionLabel: null, unitLabel: 'Casa' };
const BLOCKS = { sectionLabel: 'Manzana', unitLabel: 'Casa' };

describe('unit-location-scheme', () => {
  it('nombra la unidad con o sin agrupación', () => {
    expect(
      formatUnitLocation(DEFAULT_UNIT_LOCATION_SCHEME, {
        section: '1',
        unit: '101',
      }),
    ).toBe('Torre 1 - Apartamento 101');
    expect(formatUnitLocation(BLOCKS, { section: '3', unit: '12' })).toBe(
      'Manzana 3 - Casa 12',
    );
    expect(formatUnitLocation(HOUSES, { section: null, unit: '45' })).toBe(
      'Casa 45',
    );
  });

  it('deriva los encabezados del CSV de los nombres', () => {
    expect(
      unitLocationColumnKeys({
        sectionLabel: 'Etapa Única',
        unitLabel: 'Lote',
      }),
    ).toEqual({ section: 'etapa_unica', unit: 'lote' });
    expect(unitLocationColumnKeys(HOUSES)).toEqual({
      section: null,
      unit: 'casa',
    });
  });

  it('rechaza agrupación y unidad con el mismo nombre', () => {
    expect(
      unitLocationSchemeError({ sectionLabel: 'Casa', unitLabel: 'casa' }),
    ).not.toBeNull();
    expect(unitLocationSchemeError(BLOCKS)).toBeNull();
  });
});
