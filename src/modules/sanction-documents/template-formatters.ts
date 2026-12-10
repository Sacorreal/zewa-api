import { parseCalendarDate } from '../../utils/business-days';
import type { VerifiedCitation } from '../ai-context/agent-kit/labeled-sources';
import {
  formatPesos,
  spanishNumberWords,
} from '../fine-assessment/rules/fine-wording';

export { formatPesos };

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** `AAAA-MM-DD` → «24 de diciembre de 2026». */
export function formatLongDate(date: string): string {
  const parsed = parseCalendarDate(date);
  return `${parsed.getUTCDate()} de ${MONTHS[parsed.getUTCMonth()]} de ${parsed.getUTCFullYear()}`;
}

/** «quince (15) días hábiles», «un (1) día hábil». */
export function termWording(days: number): string {
  const unit = days === 1 ? 'día hábil' : 'días hábiles';
  return `${spanishNumberWords(days)} (${days}) ${unit}`;
}

/** «A y B», «A, B y C». */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`;
}

/** Formatea una fecha opcional; `null` si no la hay (la variable queda faltante). */
export const longDateOrNull = (
  date: string | null | undefined,
): string | null => (date ? formatLongDate(date) : null);

/** «Reglamento de Propiedad Horizontal, artículo 45, numeral 3». */
export function formatCitation({
  documentName,
  article,
  numeral,
}: Pick<VerifiedCitation, 'documentName' | 'article' | 'numeral'>): string {
  const parts = [documentName];
  if (article) parts.push(`artículo ${article}`);
  if (numeral) parts.push(`numeral ${numeral}`);
  return parts.join(', ');
}

/** Varias citas, sin repetir: «A, artículo 1; B, artículo 2». */
export const formatCitations = (
  citations: readonly Pick<
    VerifiedCitation,
    'documentName' | 'article' | 'numeral'
  >[],
): string => [...new Set(citations.map(formatCitation))].join('; ');
