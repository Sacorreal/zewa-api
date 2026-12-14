import type { UploadedFileData } from '../../shared/http/uploaded-file';
import { JPEG_BYTES, PNG_BYTES } from './image.fixtures';
import { assertPngUpload, type PngUploadRule } from './png-upload';

const RULE: PngUploadRule = {
  maxBytes: 1024,
  messages: {
    empty: 'vacía',
    tooLarge: 'grande',
    notPng: 'no es PNG',
    mismatch: 'no coincide',
  },
};

const file = (overrides: Partial<UploadedFileData> = {}): UploadedFileData => ({
  originalname: 'firma.png',
  mimetype: 'image/png',
  buffer: PNG_BYTES,
  size: PNG_BYTES.length,
  ...overrides,
});

describe('assertPngUpload', () => {
  it('devuelve el PNG validado', () => {
    expect(assertPngUpload(file(), RULE)).toEqual({
      fileName: 'firma.png',
      body: PNG_BYTES,
      contentType: 'image/png',
    });
  });

  it('rechaza un archivo vacío o mayor al tope con el mensaje de la regla', () => {
    expect(() => assertPngUpload(file({ size: 0 }), RULE)).toThrow('vacía');
    expect(() => assertPngUpload(file({ size: 1025 }), RULE)).toThrow('grande');
  });

  it('rechaza un JPG y un archivo renombrado a .png por su contenido', () => {
    expect(() =>
      assertPngUpload(
        file({ buffer: JPEG_BYTES, mimetype: 'image/jpeg' }),
        RULE,
      ),
    ).toThrow('no es PNG');
    expect(() =>
      assertPngUpload(file({ buffer: Buffer.from('texto plano') }), RULE),
    ).toThrow('no es PNG');
  });

  it('rechaza un MIME declarado distinto del contenido', () => {
    expect(() =>
      assertPngUpload(file({ mimetype: 'image/jpeg' }), RULE),
    ).toThrow('no coincide');
  });
});
