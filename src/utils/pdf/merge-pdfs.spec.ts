import { PDFDocument } from 'pdf-lib';
import { countPdfPages, InvalidPdfError, mergePdfs } from './merge-pdfs';

async function pdfWithPages(pages: number): Promise<Buffer> {
  const document = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) document.addPage();
  return Buffer.from(await document.save());
}

describe('mergePdfs', () => {
  it('une todas las páginas en el orden recibido', async () => {
    const merged = await mergePdfs([
      { fileName: 'a.pdf', content: await pdfWithPages(2) },
      { fileName: 'b.pdf', content: await pdfWithPages(1) },
      { fileName: 'c.pdf', content: await pdfWithPages(3) },
    ]);

    await expect(
      countPdfPages({ fileName: 'merged.pdf', content: merged }),
    ).resolves.toBe(6);
  });

  it('identifica el archivo que no es un PDF', async () => {
    const promise = mergePdfs([
      { fileName: 'bueno.pdf', content: await pdfWithPages(1) },
      { fileName: 'dañado.pdf', content: Buffer.from('no es un pdf') },
    ]);

    await expect(promise).rejects.toThrow(InvalidPdfError);
    await expect(promise).rejects.toThrow('dañado.pdf');
  });

  it('rechaza un archivo con la cabecera %PDF pero sin estructura', async () => {
    await expect(
      countPdfPages({
        fileName: 'acta.pdf',
        content: Buffer.from('%PDF-1.7 dañado'),
      }),
    ).rejects.toThrow(InvalidPdfError);
  });
});
