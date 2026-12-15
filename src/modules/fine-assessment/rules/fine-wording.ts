import type { VerifiedCitation } from '../../ai-context/agent-kit/labeled-sources';
import { FineModifierKind, FineUnit, LEGAL_CAP_REFERENCE } from './fine-rule';

type Gender = 'masculine' | 'feminine';

const UNITS = [
  'cero',
  'uno',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'trece',
  'catorce',
  'quince',
  'dieciséis',
  'diecisiete',
  'dieciocho',
  'diecinueve',
  'veinte',
  'veintiuno',
  'veintidós',
  'veintitrés',
  'veinticuatro',
  'veinticinco',
  'veintiséis',
  'veintisiete',
  'veintiocho',
  'veintinueve',
];
const TENS = [
  '',
  '',
  '',
  'treinta',
  'cuarenta',
  'cincuenta',
  'sesenta',
  'setenta',
  'ochenta',
  'noventa',
];
const HUNDREDS = [
  '',
  'ciento',
  'doscientos',
  'trescientos',
  'cuatrocientos',
  'quinientos',
  'seiscientos',
  'setecientos',
  'ochocientos',
  'novecientos',
];

/** «uno» delante de un sustantivo: «un», «una», «veintiún», «veintiuna». */
const withGender = (words: string, gender: Gender): string => {
  if (gender === 'feminine') {
    return words
      .replace(/ientos\b/g, 'ientas')
      .replace(/uno$/, 'una')
      .replace(/^un$/, 'una');
  }
  return words.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
};

function belowHundred(n: number): string {
  if (n < 30) return UNITS[n];
  const tens = TENS[Math.floor(n / 10)];
  const units = n % 10;
  return units ? `${tens} y ${UNITS[units]}` : tens;
}

/** Número entero de 0 a 999 en letras, concordado con el sustantivo que acompaña. */
export function spanishNumberWords(
  value: number,
  gender: Gender = 'masculine',
): string {
  if (!Number.isInteger(value) || value < 0 || value > 999) {
    throw new RangeError(`Sin forma en letras para ${value}.`);
  }
  if (value === 100) return 'cien';
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts = [
    hundreds ? HUNDREDS[hundreds] : '',
    rest || !hundreds ? belowHundred(rest) : '',
  ].filter(Boolean);
  return withGender(parts.join(' '), gender);
}

const MILLION = 1_000_000;

/** Entero menor de un millón en letras: «mil», «veintiún mil doscientos». */
function belowMillionWords(value: number): string {
  const thousands = Math.floor(value / 1000);
  const rest = value % 1000;
  const parts: string[] = [];
  if (thousands) {
    parts.push(
      thousands === 1 ? 'mil' : `${spanishNumberWords(thousands)} mil`,
    );
  }
  if (rest || !thousands) parts.push(spanishNumberWords(rest));
  return parts.join(' ');
}

/**
 * Entero de 0 a 999.999.999.999 en letras, en la forma que va delante de un
 * sustantivo masculino: «un millón doscientos mil», «veintiún mil».
 */
export function integerWords(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value >= MILLION * MILLION) {
    throw new RangeError(`Sin forma en letras para ${value}.`);
  }
  const millions = Math.floor(value / MILLION);
  const rest = value % MILLION;
  if (!millions) return belowMillionWords(rest);
  const head =
    millions === 1 ? 'un millón' : `${belowMillionWords(millions)} millones`;
  return rest ? `${head} ${belowMillionWords(rest)}` : head;
}

/** [VALOR SANCION EN LETRAS]: «trescientos cincuenta mil pesos m/cte.», «dos millones de pesos m/cte.». */
export function pesosInWords(amount: number): string {
  const value = Math.round(amount);
  const exactMillions = value >= MILLION && value % MILLION === 0;
  return `${integerWords(value)}${exactMillions ? ' de' : ''} pesos m/cte.`;
}

const decimal = (value: number): string =>
  String(Number(value.toFixed(4))).replace('.', ',');

/** «dos (2)» si cabe en letras; si no, solo la cifra («1,5»). */
const quantity = (value: number, gender: Gender): string =>
  Number.isInteger(value) && value >= 0 && value <= 999
    ? `${spanishNumberWords(value, gender)} (${value})`
    : decimal(value);

/** «$ 350.000». */
export const formatPesos = (amount: number): string =>
  `$ ${Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

/** «una (1) cuota de la expensa común», «cincuenta por ciento (50 %) de la cuota...», «$ 200.000», «un (1) salario mínimo...». */
export function amountWording(value: number, unit: FineUnit): string {
  switch (unit) {
    case FineUnit.Installments:
      return `${quantity(value, 'feminine')} ${value === 1 ? 'cuota' : 'cuotas'} de la expensa común`;
    case FineUnit.Percent:
      return Number.isInteger(value) && value <= 999
        ? `${spanishNumberWords(value)} por ciento (${value} %) de la cuota de la expensa común`
        : `${decimal(value)} % de la cuota de la expensa común`;
    case FineUnit.Pesos:
      return formatPesos(value);
    case FineUnit.MinimumWages:
      return `${quantity(value, 'masculine')} ${value === 1 ? 'salario mínimo mensual legal vigente' : 'salarios mínimos mensuales legales vigentes'} (SMMLV)`;
  }
}

export const modifierKindWording = (kind: FineModifierKind): string =>
  kind === FineModifierKind.Aggravating ? 'agravante' : 'atenuante';

export const ordinal = (occurrence: number): string => `${occurrence}.ª`;

const labeled = (prefix: string, value: string | null): string | null => {
  if (!value) return null;
  return /^[a-záéíóúñ]/i.test(value) ? value : `${prefix} ${value}`;
};

/** «Manual de convivencia, art. 32, num. 4, p. 11». */
export const citationWording = (citation: VerifiedCitation): string =>
  [
    citation.documentName,
    labeled('art.', citation.article),
    labeled('num.', citation.numeral),
    labeled('p.', citation.page),
  ]
    .filter(Boolean)
    .join(', ');

export const ADMINISTRATOR_RULE_BASIS =
  'regla de tasación definida por la administración del conjunto';

/** Fundamento de la tasación: las citas de la regla y, si se limitó el valor, la ley. */
export function basisWording(
  citations: readonly VerifiedCitation[],
  basis: string | null,
  legallyCapped: boolean,
): string {
  const unique = [...new Set(citations.map(citationWording))];
  const parts = unique.length
    ? unique
    : [basis?.trim() || ADMINISTRATOR_RULE_BASIS];
  if (legallyCapped) parts.push(`valor limitado por la ${LEGAL_CAP_REFERENCE}`);
  return parts.join('; ');
}
