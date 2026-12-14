import { PDFDocument } from 'pdf-lib';

export interface PdfSource {
  /** Para identificar el archivo en los mensajes de error. */
  fileName: string;
  content: Buffer;
}

/** Un PDF que no se puede leer (dañado, cifrado o que no es PDF). */
export class InvalidPdfError extends Error {
  constructor(readonly fileName: string) {
    super(
      `El archivo «${fileName}» no es un PDF válido o está protegido con contraseña.`,
    );
    this.name = 'InvalidPdfError';
  }
}

/**
 * pdf-lib acepta en silencio un archivo con la cabecera `%PDF` pero sin
 * estructura, y falla después; leer sus páginas lo detecta al cargarlo.
 */
async function loadPdf({ fileName, content }: PdfSource): Promise<PDFDocument> {
  try {
    const document = await PDFDocument.load(content);
    document.getPageCount();
    return document;
  } catch {
    throw new InvalidPdfError(fileName);
  }
}

/** Comprueba que el archivo se pueda leer como PDF y cuenta sus páginas. */
export async function countPdfPages(source: PdfSource): Promise<number> {
  return (await loadPdf(source)).getPageCount();
}

/** Une los PDF en el orden recibido, conservando todas sus páginas. */
export async function mergePdfs(
  sources: readonly PdfSource[],
): Promise<Buffer> {
  const merged = await PDFDocument.create();
  for (const source of sources) {
    const document = await loadPdf(source);
    const pages = await merged.copyPages(document, document.getPageIndices());
    pages.forEach((page) => merged.addPage(page));
  }
  return Buffer.from(await merged.save());
}
