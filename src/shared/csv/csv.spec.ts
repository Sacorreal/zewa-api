import {
  buildCsvTemplate,
  type CsvColumn,
  normalizeKey,
  parseCsv,
} from './csv';
import { CsvValidationException } from './csv-validation.exception';

type Column = 'torre' | 'apartamento' | 'numero_documento';

const COLUMNS: readonly CsvColumn<Column>[] = [
  { key: 'torre', required: true, description: '' },
  { key: 'apartamento', required: true, description: '' },
  { key: 'numero_documento', required: false, description: '' },
];

const csv = (text: string) => Buffer.from(text, 'utf8');
const BOM = String.fromCharCode(0xfeff);

function errorsOf(action: () => unknown): string[] {
  try {
    action();
  } catch (error) {
    if (error instanceof CsvValidationException) {
      return error.errors.map(({ message }) => message);
    }
    throw error;
  }
  throw new Error('Se esperaba CsvValidationException.');
}

describe('normalizeKey', () => {
  it('quita tildes, pasa a minúsculas y une con guion bajo', () => {
    expect(normalizeKey('  Número Documento ')).toBe('numero_documento');
  });
});

describe('parseCsv', () => {
  it('lee separador «;» con BOM y encabezados con tildes o mayúsculas', () => {
    const rows = parseCsv(
      csv(`${BOM}Torre;Apartamento;Número documento\r\n1;101;123\r\n`),
      COLUMNS,
    );
    expect(rows).toEqual([
      {
        line: 2,
        values: { torre: '1', apartamento: '101', numero_documento: '123' },
      },
    ]);
  });

  it('lee separador «,», ignora columnas desconocidas y celdas vacías', () => {
    const rows = parseCsv(csv('torre,apartamento,otra\n2, 202 ,x\n'), COLUMNS);
    expect(rows).toEqual([
      { line: 2, values: { torre: '2', apartamento: '202' } },
    ]);
  });

  it('omite las filas vacías y conserva el número de línea real', () => {
    const rows = parseCsv(csv('torre;apartamento\n;\n1;101\n'), COLUMNS);
    expect(rows).toEqual([
      { line: 3, values: { torre: '1', apartamento: '101' } },
    ]);
  });

  it('exige las columnas obligatorias', () => {
    expect(errorsOf(() => parseCsv(csv('torre\n1\n'), COLUMNS))).toEqual([
      expect.stringContaining('Faltan columnas obligatorias: apartamento'),
    ]);
  });

  it('rechaza un archivo sin filas', () => {
    expect(
      errorsOf(() => parseCsv(csv('torre;apartamento\n'), COLUMNS)),
    ).toEqual(['El archivo no tiene filas para importar.']);
  });

  it('rechaza un CSV mal formado', () => {
    expect(
      errorsOf(() => parseCsv(csv('torre;apartamento\n"1;101\n'), COLUMNS)),
    ).toEqual([expect.stringContaining('no es un CSV válido')]);
  });
});

describe('buildCsvTemplate', () => {
  it('genera los encabezados separados por «;» con BOM', () => {
    expect(buildCsvTemplate(COLUMNS).toString('utf8')).toBe(
      `${BOM}torre;apartamento;numero_documento\r\n`,
    );
  });
});

describe('CsvValidationException', () => {
  it('resume y describe cada error con su fila y columna', () => {
    const exception = new CsvValidationException([
      { line: 3, column: 'coeficiente', message: 'Debe ser mayor que 0.' },
      { message: 'Error general.' },
    ]);
    expect(exception.getResponse()).toMatchObject({
      message: [
        'El archivo tiene 2 errores; no se guardó ningún registro.',
        'Fila 3, «coeficiente»: Debe ser mayor que 0.',
        'Error general.',
      ],
    });
  });
});
