import { CsvError, parse } from 'csv-parse/sync';
import {
  type CsvRowError,
  CsvValidationException,
} from './csv-validation.exception';

/** Columna de una plantilla de carga masiva. */
export interface CsvColumn<K extends string = string> {
  key: K;
  required: boolean;
  description: string;
  /** Encabezados anteriores que aún se aceptan para esta columna (normalizados). */
  aliases?: readonly string[];
}

export interface CsvRow<K extends string = string> {
  /** Línea del archivo (la 1 es el encabezado). */
  line: number;
  values: Partial<Record<K, string>>;
}

export const MAX_CSV_ROWS = 5000;
const UTF8_BOM = '\ufeff';
/** Excel en es-CO separa con `;`; la plantilla usa ese separador. */
const TEMPLATE_DELIMITER = ';';
const DELIMITERS = [';', ','] as const;

/** Clave comparable: `Número Documento` → `numero_documento` (encabezados y valores de catálogo). */
export function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

/** Archivo de la plantilla: BOM (para que Excel lea las tildes) y encabezados. */
export function buildCsvTemplate(columns: readonly CsvColumn[]): Buffer {
  const header = columns.map(({ key }) => key).join(TEMPLATE_DELIMITER);
  return Buffer.from(`${UTF8_BOM}${header}\r\n`, 'utf8');
}

/**
 * Lee un CSV con encabezados (separador `;` o `,`, con o sin BOM) y valida que
 * estén las columnas obligatorias. Las columnas desconocidas se ignoran.
 */
export function parseCsv<K extends string>(
  content: Buffer,
  columns: readonly CsvColumn<K>[],
): CsvRow<K>[] {
  const text = content.toString('utf8').replace(/^\ufeff/, '');
  const [header, ...rows] = readRecords(text);
  if (!header) fail({ message: 'El archivo está vacío.' });

  const headers = header.record.map(normalizeKey).map(canonicalKey(columns));
  const missing = columns
    .filter(({ key, required }) => required && !headers.includes(key))
    .map(({ key }) => key);
  if (missing.length > 0) {
    fail({
      line: 1,
      message: `Faltan columnas obligatorias: ${missing.join(', ')}. Descarga la plantilla para ver el formato.`,
    });
  }

  const dataRows = rows.filter(({ record }) =>
    record.some((cell) => cell.trim() !== ''),
  );
  if (dataRows.length === 0) {
    fail({ message: 'El archivo no tiene filas para importar.' });
  }
  if (dataRows.length > MAX_CSV_ROWS) {
    fail({
      message: `El archivo supera el máximo de ${MAX_CSV_ROWS} filas por carga.`,
    });
  }

  const known = new Set<string>(columns.map(({ key }) => key));
  return dataRows.map(({ record, line }) => {
    const values: Partial<Record<K, string>> = {};
    headers.forEach((key, index) => {
      const cell = record[index]?.trim();
      if (known.has(key) && cell) values[key as K] = cell;
    });
    return { line, values };
  });
}

/** Encabezado → clave de su columna (por la clave o por uno de sus alias). */
function canonicalKey(
  columns: readonly CsvColumn[],
): (header: string) => string {
  const byAlias = new Map(
    columns.flatMap(({ key, aliases = [] }) =>
      aliases.map((alias) => [alias, key] as const),
    ),
  );
  return (header) => byAlias.get(header) ?? header;
}

interface RawRecord {
  record: string[];
  line: number;
}

function readRecords(text: string): RawRecord[] {
  try {
    // Con `info: true` cada registro llega como `{ record, info }`; los tipos
    // de csv-parse no modelan esa variante.
    const parsed = parse(text, {
      delimiter: detectDelimiter(text),
      relax_column_count: true,
      skip_empty_lines: true,
      info: true,
    }) as unknown as { record: string[]; info: { lines: number } }[];
    return parsed.map(({ record, info }) => ({ record, line: info.lines }));
  } catch (error) {
    if (error instanceof CsvError) {
      fail({
        line: typeof error.lines === 'number' ? error.lines : undefined,
        message: 'El archivo no es un CSV válido (revisa las comillas).',
      });
    }
    throw error;
  }
}

/** El separador más frecuente en la línea de encabezados. */
function detectDelimiter(text: string): string {
  const [firstLine = ''] = text.split(/\r?\n/, 1);
  const count = (delimiter: string) => firstLine.split(delimiter).length;
  return DELIMITERS.reduce<string>(
    (best, candidate) => (count(candidate) > count(best) ? candidate : best),
    DELIMITERS[0],
  );
}

function fail(error: CsvRowError): never {
  throw new CsvValidationException([error]);
}
