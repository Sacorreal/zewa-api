import type {
  PdfBlock,
  PdfBlockType,
  PdfFieldsBlock,
  PdfHeadingBlock,
  PdfListBlock,
  PdfParagraphBlock,
  PdfSignatureBlock,
  PdfSpacerBlock,
  PdfTableBlock,
} from './pdf.types';
import { readPngSize } from './pdf-logo';

type PdfDoc = PDFKit.PDFDocument;

export const PDF_STYLES = {
  fonts: { regular: 'Helvetica', bold: 'Helvetica-Bold' },
  title: { fontSize: 20, gapAfter: 1 },
  headingFontSize: { 1: 16, 2: 14, 3: 12 },
  bodyFontSize: 11,
  blockGap: 0.6,
  table: { cellPadding: 4, lineColor: '#D0D5DD', lineWidth: 0.5 },
  signature: { maxImageWidth: 200, maxImageHeight: 60, imageGap: 4 },
} as const;

type BlockRenderer<T extends PdfBlock> = (doc: PdfDoc, block: T) => void;

type BlockRendererRegistry = {
  [K in PdfBlockType]: BlockRenderer<Extract<PdfBlock, { type: K }>>;
};

const useBodyFont = (doc: PdfDoc, bold = false) =>
  doc
    .font(bold ? PDF_STYLES.fonts.bold : PDF_STYLES.fonts.regular)
    .fontSize(PDF_STYLES.bodyFontSize);

const usableWidth = (doc: PdfDoc) =>
  doc.page.width - doc.page.margins.left - doc.page.margins.right;

const bottomLimit = (doc: PdfDoc) => doc.page.height - doc.page.margins.bottom;

export function renderTitle(doc: PdfDoc, title: string): void {
  doc
    .font(PDF_STYLES.fonts.bold)
    .fontSize(PDF_STYLES.title.fontSize)
    .text(title)
    .moveDown(PDF_STYLES.title.gapAfter);
}

const renderHeading: BlockRenderer<PdfHeadingBlock> = (doc, block) => {
  doc
    .font(PDF_STYLES.fonts.bold)
    .fontSize(PDF_STYLES.headingFontSize[block.level ?? 1])
    .text(block.text)
    .moveDown(PDF_STYLES.blockGap / 2);
};

const renderParagraph: BlockRenderer<PdfParagraphBlock> = (doc, block) => {
  useBodyFont(doc, block.bold)
    .text(block.text, { align: block.align ?? 'left' })
    .moveDown(PDF_STYLES.blockGap);
};

const renderList: BlockRenderer<PdfListBlock> = (doc, block) => {
  useBodyFont(doc)
    .list(block.items, { listType: block.ordered ? 'numbered' : 'bullet' })
    .moveDown(PDF_STYLES.blockGap);
};

const renderFields: BlockRenderer<PdfFieldsBlock> = (doc, block) => {
  block.items.forEach(({ label, value }) => {
    useBodyFont(doc, true).text(`${label}: `, { continued: true });
    useBodyFont(doc).text(value);
  });
  doc.moveDown(PDF_STYLES.blockGap);
};

const renderSpacer: BlockRenderer<PdfSpacerBlock> = (doc, block) => {
  doc.moveDown(block.lines ?? 1);
};

function assertTableShape(block: PdfTableBlock): void {
  const invalidRow = block.rows.findIndex(
    (row) => row.length !== block.columns.length,
  );
  if (invalidRow !== -1) {
    throw new Error(
      `La fila ${invalidRow} de la tabla tiene ${block.rows[invalidRow].length} celdas y se esperaban ${block.columns.length}.`,
    );
  }
}

function drawTableRow(doc: PdfDoc, cells: string[], bold: boolean): void {
  const { cellPadding, lineColor, lineWidth } = PDF_STYLES.table;
  const left = doc.page.margins.left;
  const columnWidth = usableWidth(doc) / cells.length;
  const textWidth = columnWidth - cellPadding * 2;

  useBodyFont(doc, bold);
  const rowHeight =
    Math.max(
      ...cells.map((cell) => doc.heightOfString(cell, { width: textWidth })),
    ) +
    cellPadding * 2;

  if (doc.y + rowHeight > bottomLimit(doc)) doc.addPage();

  const top = doc.y;
  cells.forEach((cell, index) => {
    doc.text(
      cell,
      left + index * columnWidth + cellPadding,
      top + cellPadding,
      {
        width: textWidth,
      },
    );
  });

  const bottom = top + rowHeight;
  doc
    .moveTo(left, bottom)
    .lineTo(left + usableWidth(doc), bottom)
    .lineWidth(lineWidth)
    .strokeColor(lineColor)
    .stroke();

  doc.x = left;
  doc.y = bottom;
}

const renderTable: BlockRenderer<PdfTableBlock> = (doc, block) => {
  assertTableShape(block);
  drawTableRow(doc, block.columns, true);
  block.rows.forEach((row) => drawTableRow(doc, row, false));
  doc.moveDown(PDF_STYLES.blockGap);
};

/** Tamaño de la imagen de la firma dentro del recuadro máximo, conservando la proporción. */
function signatureImageSize(image: Buffer): { width: number; height: number } {
  const natural = readPngSize(image, 'La imagen de la firma');
  const { maxImageWidth, maxImageHeight } = PDF_STYLES.signature;
  const scale = Math.min(
    maxImageWidth / natural.width,
    maxImageHeight / natural.height,
    1,
  );
  return { width: natural.width * scale, height: natural.height * scale };
}

const renderSignature: BlockRenderer<PdfSignatureBlock> = (doc, block) => {
  const { imageGap } = PDF_STYLES.signature;
  const { lineColor, lineWidth } = PDF_STYLES.table;
  const image = block.image ? signatureImageSize(block.image) : null;
  const width = usableWidth(doc);
  const linesHeight = block.lines.reduce(
    (total, line, index) =>
      total + useBodyFont(doc, index === 0).heightOfString(line, { width }),
    0,
  );
  const height = (image ? image.height + imageGap : 0) + linesHeight;
  if (doc.y + height > bottomLimit(doc)) doc.addPage();

  const left = doc.page.margins.left;
  if (block.image && image) {
    const top = doc.y;
    doc.image(block.image, left, top, image);
    doc.y = top + image.height + imageGap;
  }
  block.lines.forEach((line, index) => {
    useBodyFont(doc, index === 0).text(line, left, doc.y, { width });
  });
  const bottom = doc.y + imageGap;
  doc
    .moveTo(left, bottom)
    .lineTo(left + width, bottom)
    .lineWidth(lineWidth)
    .strokeColor(lineColor)
    .stroke();
  doc.x = left;
  doc.y = bottom;
  doc.moveDown(PDF_STYLES.blockGap * 2);
};

export const BLOCK_RENDERERS: BlockRendererRegistry = {
  heading: renderHeading,
  paragraph: renderParagraph,
  list: renderList,
  table: renderTable,
  fields: renderFields,
  spacer: renderSpacer,
  signature: renderSignature,
};

const FOOTER_FONT_SIZE = 8;

/**
 * Escribe el pie en cada página ya generada. Se escribe dentro del margen
 * inferior, que se anula mientras tanto para que pdfkit no agregue páginas.
 */
export function renderFooter(doc: PdfDoc, footer: string): void {
  const { start, count } = doc.bufferedPageRange();
  for (let index = start; index < start + count; index += 1) {
    doc.switchToPage(index);
    const { margins } = doc.page;
    const bottomMargin = margins.bottom;
    margins.bottom = 0;
    doc
      .font(PDF_STYLES.fonts.regular)
      .fontSize(FOOTER_FONT_SIZE)
      .fillColor('#667085')
      .text(footer, margins.left, doc.page.height - bottomMargin / 2, {
        width: usableWidth(doc),
        align: 'center',
        lineBreak: false,
      })
      .fillColor('black');
    margins.bottom = bottomMargin;
  }
}

export function renderBlock(doc: PdfDoc, block: PdfBlock): void {
  const renderer = BLOCK_RENDERERS[block.type] as BlockRenderer<PdfBlock>;
  renderer(doc, block);
}
