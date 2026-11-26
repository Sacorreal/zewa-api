import type { UploadedFileData } from '../../shared/http/uploaded-file';
import {
  DocumentFilePipe,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENTS_PER_UPLOAD,
  nameDocuments,
  validateDocumentFile,
} from './tenant-document-file';

const file = (overrides: Partial<UploadedFileData> = {}): UploadedFileData => ({
  originalname: 'reglamento.docx',
  mimetype:
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  buffer: Buffer.from('contenido'),
  size: 9,
  ...overrides,
});

describe('validateDocumentFile', () => {
  it('acepta cualquier formato y conserva el tipo declarado', () => {
    expect(validateDocumentFile(file({ mimetype: 'Image/JPEG' }))).toEqual({
      fileName: 'reglamento.docx',
      body: Buffer.from('contenido'),
      contentType: 'image/jpeg',
    });
  });

  it('usa application/octet-stream si no se declara tipo', () => {
    expect(validateDocumentFile(file({ mimetype: '' })).contentType).toBe(
      'application/octet-stream',
    );
  });

  it('rechaza archivos vacíos o mayores a 20 MB', () => {
    expect(() => validateDocumentFile(file({ size: 0 }))).toThrow(
      'El documento «reglamento.docx» está vacío.',
    );
    expect(() =>
      validateDocumentFile(file({ size: MAX_DOCUMENT_BYTES + 1 })),
    ).toThrow('El documento «reglamento.docx» supera 20 MB.');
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
