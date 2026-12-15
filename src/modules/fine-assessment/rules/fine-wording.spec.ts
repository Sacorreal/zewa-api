import { FineUnit } from './fine-rule';
import { citationFixture } from './fine-rule.fixtures';
import {
  amountWording,
  basisWording,
  formatPesos,
  integerWords,
  pesosInWords,
  spanishNumberWords,
} from './fine-wording';

describe('fine-wording', () => {
  it.each([
    [0, 'masculine', 'cero'],
    [1, 'masculine', 'un'],
    [1, 'feminine', 'una'],
    [21, 'masculine', 'veintiún'],
    [21, 'feminine', 'veintiuna'],
    [31, 'masculine', 'treinta y un'],
    [50, 'masculine', 'cincuenta'],
    [100, 'masculine', 'cien'],
    [120, 'masculine', 'ciento veinte'],
    [200, 'feminine', 'doscientas'],
    [516, 'masculine', 'quinientos dieciséis'],
  ] as const)('%i (%s) → «%s»', (value, gender, expected) => {
    expect(spanishNumberWords(value, gender)).toBe(expected);
  });

  it('expresa cantidades en cuotas, porcentaje o pesos', () => {
    expect(amountWording(1, FineUnit.Installments)).toBe(
      'una (1) cuota de la expensa común',
    );
    expect(amountWording(1.5, FineUnit.Installments)).toBe(
      '1,5 cuotas de la expensa común',
    );
    expect(amountWording(50, FineUnit.Percent)).toBe(
      'cincuenta por ciento (50 %) de la cuota de la expensa común',
    );
    expect(amountWording(200_000, FineUnit.Pesos)).toBe('$ 200.000');
    expect(amountWording(1, FineUnit.MinimumWages)).toBe(
      'un (1) salario mínimo mensual legal vigente (SMMLV)',
    );
    expect(amountWording(0.5, FineUnit.MinimumWages)).toBe(
      '0,5 salarios mínimos mensuales legales vigentes (SMMLV)',
    );
    expect(formatPesos(1_234_567)).toBe('$ 1.234.567');
  });

  it('arma el fundamento con las citas o con el texto de la regla', () => {
    expect(basisWording([citationFixture, citationFixture], null, false)).toBe(
      'Manual de convivencia, art. 32, num. 4',
    );
    expect(
      basisWording([{ ...citationFixture, article: 'Artículo 8' }], null, true),
    ).toBe(
      'Manual de convivencia, Artículo 8, num. 4; valor limitado por la Ley 675 de 2001, art. 59, num. 2',
    );
    expect(basisWording([], 'Reglamento de PH, art. 45, num. 2', false)).toBe(
      'Reglamento de PH, art. 45, num. 2',
    );
  });

  describe('pesosInWords', () => {
    it.each([
      [350_000, 'trescientos cincuenta mil pesos m/cte.'],
      [1_000_000, 'un millón de pesos m/cte.'],
      [1_200_000, 'un millón doscientos mil pesos m/cte.'],
      [2_000_000, 'dos millones de pesos m/cte.'],
      [21_000, 'veintiún mil pesos m/cte.'],
      [101_000, 'ciento un mil pesos m/cte.'],
      [1_001, 'mil un pesos m/cte.'],
      [0, 'cero pesos m/cte.'],
    ])('%d → %s', (amount, words) => {
      expect(pesosInWords(amount)).toBe(words);
    });

    it('rechaza valores sin forma en letras', () => {
      expect(() => integerWords(-1)).toThrow(RangeError);
      expect(() => integerWords(1e12)).toThrow(RangeError);
    });
  });
});
