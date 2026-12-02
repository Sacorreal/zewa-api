import { DocumentOmission, prepareDocuments } from './document-content';

const doc = (fileName: string, contentType: string, body = 'contenido') => ({
  fileName,
  contentType,
  sizeBytes: Buffer.byteLength(body),
  read: jest.fn().mockResolvedValue(Buffer.from(body)),
});

describe('prepareDocuments', () => {
  it('convierte cada formato y conserva el orden', async () => {
    const prepared = await prepareDocuments(
      [
        doc('acta.pdf', 'application/pdf'),
        doc('foto.jpg', 'image/jpeg'),
        doc('notas.txt', 'text/plain', 'hola'),
        doc('captura.PNG', 'application/octet-stream'),
      ],
      1_000,
    );

    expect(prepared.map(({ part }) => part?.type)).toEqual([
      'pdf',
      'image',
      'text',
      'image',
    ]);
    expect(prepared[2].part).toEqual({ type: 'text', text: 'hola' });
    expect(prepared[3].part).toMatchObject({ mediaType: 'image/png' });
  });

  it('marca los formatos que el modelo no puede leer sin descargarlos', async () => {
    const audio = doc('grabacion.mp3', 'audio/mpeg');
    const word = doc(
      'reglamento.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );

    const disguised = doc('audio.pdf', 'audio/mpeg');

    const prepared = await prepareDocuments([audio, word, disguised], 1_000);

    expect(prepared.map(({ omission }) => omission)).toEqual([
      DocumentOmission.UnsupportedFormat,
      DocumentOmission.UnsupportedFormat,
      DocumentOmission.UnsupportedFormat,
    ]);
    expect(audio.read).not.toHaveBeenCalled();
    expect(word.read).not.toHaveBeenCalled();
  });

  it('no trunca: lo que excede el presupuesto queda omitido', async () => {
    const prepared = await prepareDocuments(
      [
        doc('a.pdf', 'application/pdf', 'aaaa'),
        doc('b.pdf', 'application/pdf', 'bbbb'),
      ],
      6,
    );

    expect(prepared.map(({ omission }) => omission)).toEqual([
      null,
      DocumentOmission.OverBudget,
    ]);
  });

  it('marca como ilegible un archivo vacío o que no se pudo leer', async () => {
    const broken = doc('roto.pdf', 'application/pdf');
    broken.read.mockRejectedValue(new Error('sin acceso'));

    const prepared = await prepareDocuments(
      [doc('vacio.pdf', 'application/pdf', ''), broken],
      1_000,
    );

    expect(prepared.map(({ omission }) => omission)).toEqual([
      DocumentOmission.Unreadable,
      DocumentOmission.Unreadable,
    ]);
  });
});
