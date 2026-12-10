import {
  councilAuthorityError,
  formatCouncilAuthority,
  normalizeCouncilAuthority,
  sameCouncilAuthority,
} from './council-authority';

describe('facultad sancionatoria del Consejo', () => {
  it('redacta documento, artículo y numeral', () => {
    expect(
      formatCouncilAuthority({
        document: 'Reglamento de Propiedad Horizontal',
        article: '45',
        numeral: '3',
      }),
    ).toBe('Reglamento de Propiedad Horizontal, artículo 45, numeral 3');
  });

  it('omite el numeral cuando no lo hay', () => {
    expect(
      formatCouncilAuthority({
        document: 'Manual de convivencia',
        article: '12',
        numeral: null,
      }),
    ).toBe('Manual de convivencia, artículo 12');
  });

  it('normaliza espacios y el numeral vacío', () => {
    expect(
      normalizeCouncilAuthority({
        document: '  Reglamento ',
        article: ' 45 ',
        numeral: '  ',
      }),
    ).toEqual({ document: 'Reglamento', article: '45', numeral: null });
  });

  it('exige documento y artículo', () => {
    expect(
      councilAuthorityError({ document: '', article: '1', numeral: null }),
    ).toMatch(/documento/);
    expect(
      councilAuthorityError({ document: 'R', article: '', numeral: null }),
    ).toMatch(/artículo/);
    expect(
      councilAuthorityError({ document: 'R', article: '1', numeral: null }),
    ).toBeNull();
  });

  it('compara dos fundamentos', () => {
    const basis = { document: 'R', article: '1', numeral: null };
    expect(sameCouncilAuthority(basis, { ...basis })).toBe(true);
    expect(sameCouncilAuthority(basis, { ...basis, numeral: '2' })).toBe(false);
  });
});
