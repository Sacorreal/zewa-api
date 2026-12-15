import { solidPng as createPng } from '../image/image.fixtures';
import { canEmbedPng, generatePdf } from './generate-pdf';
import { readPngSize } from './pdf-logo';
import type { PdfDocumentDefinition } from './pdf.types';

const ALL_BLOCKS_DOCUMENT: PdfDocumentDefinition = {
  title: 'Acta de reunión del consejo',
  metadata: {
    author: 'ZEWA',
    subject: 'Acta',
    keywords: ['acta', 'consejo'],
  },
  pageSize: 'A4',
  blocks: [
    { type: 'heading', text: 'Orden del día', level: 1 },
    { type: 'heading', text: 'Asistentes', level: 3 },
    {
      type: 'paragraph',
      text: 'Se verificó el quórum y se aprobó el orden del día. Señalización y mantenimiento.',
      align: 'justify',
    },
    { type: 'list', items: ['Lectura del acta', 'Informe financiero'] },
    { type: 'list', items: ['Primero', 'Segundo'], ordered: true },
    { type: 'spacer', lines: 2 },
    {
      type: 'table',
      columns: ['Contratista', 'Objeto', 'Vence'],
      rows: [
        ['Vigilancia Andina', 'Seguridad', '31/12/2025'],
        ['Aseo Norte', 'Aseo zonas comunes', '28/02/2026'],
      ],
    },
  ],
};

const asText = (pdf: Buffer) => pdf.toString('latin1');

describe('generatePdf', () => {
  it('devuelve un Buffer con un PDF válido', async () => {
    const pdf = await generatePdf(ALL_BLOCKS_DOCUMENT);

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(asText(pdf.subarray(0, 5))).toBe('%PDF-');
    expect(asText(pdf).trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('genera un documento solo con título cuando no hay bloques', async () => {
    const pdf = await generatePdf({ title: 'Documento vacío', blocks: [] });

    expect(asText(pdf.subarray(0, 5))).toBe('%PDF-');
  });

  it('pagina tablas largas sin fallar', async () => {
    const rows = Array.from({ length: 120 }, (_, index) => [
      `Fila ${index}`,
      'Detalle',
    ]);

    const pdf = await generatePdf({
      title: 'Tabla extensa',
      blocks: [{ type: 'table', columns: ['Nombre', 'Detalle'], rows }],
    });

    const pageCount = asText(pdf).match(/\/Type \/Page\b/g)?.length ?? 0;
    expect(pageCount).toBeGreaterThan(1);
  });

  it('escribe el pie en todas las páginas sin agregar páginas', async () => {
    const rows = Array.from({ length: 120 }, (_, index) => [`Fila ${index}`]);
    const withoutFooter = await generatePdf({
      title: 'Con pie',
      blocks: [{ type: 'table', columns: ['Nombre'], rows }],
    });
    const withFooter = await generatePdf(
      {
        title: 'Con pie',
        blocks: [
          { type: 'fields', items: [{ label: 'EXPEDIENTE No', value: 'X-1' }] },
          { type: 'table', columns: ['Nombre'], rows },
        ],
        footer: 'Firmado electrónicamente',
      },
      { compress: false },
    );
    const pages = (pdf: Buffer) =>
      asText(pdf).match(/\/Type \/Page\b/g)?.length ?? 0;
    expect(pages(withFooter)).toBe(pages(withoutFooter));
    // pdfkit escribe el texto en hexadecimal y lo parte por el interletrado:
    // «Fir» (466972) es el inicio de cada pie.
    const footers = asText(withFooter).match(/<466972>/g)?.length ?? 0;
    expect(footers).toBe(pages(withFooter));
  });

  it('incluye el título en los metadatos del documento', async () => {
    const pdf = await generatePdf(
      { title: 'Informe mensual', blocks: [] },
      { compress: false },
    );

    expect(asText(pdf)).toContain('/Title');
    expect(asText(pdf)).toContain('Informe mensual');
  });

  describe('logo', () => {
    it('incrusta un logo PNG en el documento', async () => {
      const pdf = await generatePdf(
        {
          title: 'Documento con logo',
          logo: { image: createPng(40, 20), width: 120, align: 'center' },
          blocks: [{ type: 'paragraph', text: 'Contenido' }],
        },
        { compress: false },
      );

      expect(asText(pdf)).toContain('/Subtype /Image');
      expect(asText(pdf)).toContain('/Width 40');
      expect(asText(pdf)).toContain('/Height 20');
    });

    it('lee el tamaño real del PNG', () => {
      expect(readPngSize(createPng(300, 150))).toEqual({
        width: 300,
        height: 150,
      });
    });

    it('rechaza un logo que no es PNG', async () => {
      const jpegHeader = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        Buffer.alloc(30),
      ]);

      await expect(
        generatePdf({
          title: 'Logo inválido',
          logo: { image: jpegHeader },
          blocks: [],
        }),
      ).rejects.toThrow('El logo debe ser una imagen PNG válida.');
    });
  });

  describe('firma', () => {
    const FIRMADO_HEX = Buffer.from('Firmado electr', 'latin1').toString('hex');
    const signatureDocument = (image?: Buffer): PdfDocumentDefinition => ({
      title: 'Hoja de firmas',
      blocks: [
        {
          type: 'signature',
          image,
          lines: ['Firmado electrónicamente por: Ana Pérez', 'Presidente'],
        },
      ],
    });

    it('incrusta la imagen escalada y escribe sus líneas', async () => {
      const pdf = asText(
        await generatePdf(signatureDocument(createPng(800, 200)), {
          compress: false,
        }),
      );

      expect(pdf).toContain('/Subtype /Image');
      expect(pdf).toContain('/Width 800');
      // «Firmado electr» en hexadecimal (pdfkit parte el texto por el interletrado).
      expect(pdf).toContain(FIRMADO_HEX);
    });

    it('sin imagen escribe solo el texto', async () => {
      const pdf = asText(
        await generatePdf(signatureDocument(), { compress: false }),
      );

      expect(pdf).not.toContain('/Subtype /Image');
      expect(pdf).toContain(FIRMADO_HEX);
    });

    it('no parte una firma entre páginas', async () => {
      const blocks = Array.from({ length: 12 }, () => ({
        type: 'signature' as const,
        image: createPng(400, 120),
        lines: ['Firmado electrónicamente por: Ana Pérez', 'Consejero'],
      }));

      const pdf = await generatePdf({ title: 'Hoja extensa', blocks });

      expect(asText(pdf).match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
    });

    it('distingue un PNG que se puede incrustar de uno dañado', async () => {
      await expect(canEmbedPng(createPng(10, 10))).resolves.toBe(true);
      const truncated = createPng(10, 10).subarray(0, 40);
      await expect(canEmbedPng(truncated)).resolves.toBe(false);
    });

    it('rechaza una imagen de firma que no es PNG', async () => {
      await expect(
        generatePdf(signatureDocument(Buffer.alloc(40))),
      ).rejects.toThrow(
        'La imagen de la firma debe ser una imagen PNG válida.',
      );
    });
  });

  it('rechaza una tabla con filas de distinto número de celdas', async () => {
    await expect(
      generatePdf({
        title: 'Tabla inválida',
        blocks: [
          { type: 'table', columns: ['A', 'B'], rows: [['solo una celda']] },
        ],
      }),
    ).rejects.toThrow('La fila 0 de la tabla tiene 1 celdas y se esperaban 2.');
  });
});
