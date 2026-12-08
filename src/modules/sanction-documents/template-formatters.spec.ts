import {
  formatLongDate,
  formatPesos,
  joinNames,
  termWording,
} from './template-formatters';
import {
  MissingTemplateVariablesError,
  resolveTemplateVariables,
} from './template-variables';

describe('formatos de las plantillas', () => {
  it('fechas en letras', () => {
    expect(formatLongDate('2026-12-24')).toBe('24 de diciembre de 2026');
    expect(formatLongDate('2026-03-05')).toBe('5 de marzo de 2026');
  });

  it('plazos en letras y número', () => {
    expect(termWording(15)).toBe('quince (15) días hábiles');
    expect(termWording(1)).toBe('un (1) día hábil');
  });

  it('dinero en pesos', () => {
    expect(formatPesos(350000)).toBe('$ 350.000');
  });

  it('nombres de varios propietarios', () => {
    expect(joinNames(['Ana'])).toBe('Ana');
    expect(joinNames(['Ana', 'Luis'])).toBe('Ana y Luis');
    expect(joinNames(['Ana', 'Luis', 'Eva'])).toBe('Ana, Luis y Eva');
  });
});

describe('resolveTemplateVariables', () => {
  it('devuelve solo las variables declaradas', () => {
    expect(
      resolveTemplateVariables(['tenantName'], {
        tenantName: ' Conjunto ',
        reason: 'x',
      }),
    ).toEqual({ tenantName: 'Conjunto' });
  });

  it('no genera el documento si falta una variable', () => {
    const resolve = () =>
      resolveTemplateVariables(['tenantName', 'tenantCity', 'reason'], {
        tenantName: 'Conjunto',
        tenantCity: '  ',
      });
    expect(resolve).toThrow(MissingTemplateVariablesError);
    expect(resolve).toThrow('[CIUDAD], [MOTIVO]');
  });
});
