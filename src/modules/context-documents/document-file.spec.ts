import type { UploadedFileData } from '../../shared/http/uploaded-file';
import {
  DocumentFilePipe,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENTS_PER_UPLOAD,
  nameDocuments,
  validateDocumentFile,
} from './document-file';

const PDF_BODY = Buffer.from('%PDF-1.7 reglamento');

const file = (overrides: Partial<UploadedFileData> = {}): UploadedFileData => ({
  originalname: 'reglamento.pdf',
  mimetype: 'application/pdf',
  buffer: PDF_BODY,
  size: PDF_BODY.length,
  ...overrides,
});

describe('validateDocumentFile', () => {
  it('acepta un PDF aunque el navegador no declare su tipo', () => {
    expect(validateDocumentFile(file({ mimetype: '' }))).toEqual({
      fileName: 'reglamento.pdf',
      body: PDF_BODY,
      contentType: 'application/pdf',
    });
  });

  it('acepta Markdown en UTF-8 por su extensión', () => {
    const markdown = Buffer.from('# Manual de convivencia\n\nArtículo 1.');
    expect(
      validateDocumentFile(
        file({
          originalname: 'Manual.MD',
          mimetype: '',
          buffer: markdown,
          size: markdown.length,
        }),
      ),
    ).toEqual({
      fileName: 'Manual.MD',
      body: markdown,
      contentType: 'text/markdown; charset=utf-8',
    });
    expect(
      validateDocumentFile(
        file({ originalname: 'ley.markdown', buffer: markdown }),
      ).contentType,
    ).toBe('text/markdown; charset=utf-8');
  });

  it('rechaza un .md que no es texto UTF-8', () => {
    const invalidUtf8 = Buffer.from([0x23, 0x20, 0xff, 0xfe]);
    const withNul = Buffer.from([0x23, 0x00, 0x41]);
    for (const buffer of [invalidUtf8, withNul]) {
      expect(() =>
        validateDocumentFile(file({ originalname: 'manual.md', buffer })),
      ).toThrow('debe ser un PDF o un archivo Markdown (.md)');
    }
  });

  it('rechaza texto sin extensión Markdown', () => {
    expect(() =>
      validateDocumentFile(
        file({ originalname: 'manual.txt', buffer: Buffer.from('# Hola') }),
      ),
    ).toThrow('debe ser un PDF o un archivo Markdown (.md)');
  });

  it('rechaza lo que no es PDF ni Markdown, aunque se declare como PDF', () => {
    expect(() =>
      validateDocumentFile(
        file({
          originalname: 'reglamento.docx',
          mimetype:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          buffer: Buffer.from('PK contenido'),
        }),
      ),
    ).toThrow(
      'El documento «reglamento.docx» debe ser un PDF o un archivo Markdown (.md).',
    );
    expect(() =>
      validateDocumentFile(file({ buffer: Buffer.from('no es pdf') })),
    ).toThrow('debe ser un PDF o un archivo Markdown (.md)');
  });

  it('rechaza archivos vacíos o mayores a 20 MB', () => {
    expect(() => validateDocumentFile(file({ size: 0 }))).toThrow(
      'El documento «reglamento.pdf» está vacío.',
    );
    expect(() =>
      validateDocumentFile(file({ size: MAX_DOCUMENT_BYTES + 1 })),
    ).toThrow('El documento «reglamento.pdf» supera 20 MB.');
  });
});

describe('nameDocuments', () => {
  const validated = validateDocumentFile(file());

  it('empareja nombres y archivos por posición', () => {
    expect(nameDocuments(['Reglamento'], [validated])).toEqual([
      { ...validated, name: 'Reglamento' },
    ]);
  });

  it('sin documentos devuelve una lista vacía', () => {
    expect(nameDocuments(undefined, [])).toEqual([]);
  });

  it('exige un nombre por archivo', () => {
    expect(() => nameDocuments([], [validated])).toThrow(
      'Cada documento debe tener un nombre y un archivo.',
    );
    expect(() => nameDocuments(['Sobrante'], [])).toThrow(
      'Cada documento debe tener un nombre y un archivo.',
    );
  });

  it('limita la cantidad de documentos', () => {
    const count = MAX_DOCUMENTS_PER_UPLOAD + 1;
    expect(() =>
      nameDocuments(
        Array.from({ length: count }, (_, index) => `Doc ${index}`),
        Array.from({ length: count }, () => validated),
      ),
    ).toThrow(`Puedes cargar hasta ${MAX_DOCUMENTS_PER_UPLOAD} documentos`);
  });

  it('limita el tamaño total a 50 MB', () => {
    const big = { ...validated, body: Buffer.alloc(MAX_DOCUMENT_BYTES) };
    expect(() => nameDocuments(['A', 'B', 'C'], [big, big, big])).toThrow(
      'Los documentos no pueden superar 50 MB en total.',
    );
  });
});

describe('DocumentFilePipe', () => {
  it('exige el archivo', () => {
    expect(() => new DocumentFilePipe().transform(undefined)).toThrow(
      'Adjunta el documento.',
    );
  });
});
