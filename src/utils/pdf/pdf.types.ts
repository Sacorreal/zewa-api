export type PdfPageSize = 'A4' | 'LETTER';

export type PdfTextAlign = 'left' | 'center' | 'right' | 'justify';

export interface PdfMetadata {
  author?: string;
  subject?: string;
  keywords?: string[];
}

export interface PdfHeadingBlock {
  type: 'heading';
  text: string;
  level?: 1 | 2 | 3;
}

export interface PdfParagraphBlock {
  type: 'paragraph';
  text: string;
  align?: PdfTextAlign;
  bold?: boolean;
}

export interface PdfListBlock {
  type: 'list';
  items: string[];
  ordered?: boolean;
}

export interface PdfTableBlock {
  type: 'table';
  columns: string[];
  rows: string[][];
}

/** Datos etiquetados («EXPEDIENTE No: …»), con la etiqueta en negrita. */
export interface PdfFieldsBlock {
  type: 'fields';
  items: { label: string; value: string }[];
}

export interface PdfSpacerBlock {
  type: 'spacer';
  lines?: number;
}

/**
 * Firma: imagen PNG opcional (escalada a un tamaño máximo) seguida de sus
 * líneas de texto; la primera va en negrita. Nunca se parte entre páginas.
 */
export interface PdfSignatureBlock {
  type: 'signature';
  image?: Buffer;
  lines: string[];
}

export type PdfBlock =
  | PdfHeadingBlock
  | PdfParagraphBlock
  | PdfListBlock
  | PdfTableBlock
  | PdfFieldsBlock
  | PdfSpacerBlock
  | PdfSignatureBlock;

export type PdfBlockType = PdfBlock['type'];

export interface PdfLogo {
  /** Contenido del archivo PNG. */
  image: Buffer;
  /** Ancho en puntos; el alto se calcula manteniendo la proporción. */
  width?: number;
  align?: 'left' | 'center' | 'right';
}

export interface PdfDocumentDefinition {
  title: string;
  logo?: PdfLogo;
  metadata?: PdfMetadata;
  pageSize?: PdfPageSize;
  blocks: PdfBlock[];
  /** Pie de página en todas las páginas (p. ej. la firma electrónica). */
  footer?: string;
}

export interface GeneratePdfOptions {
  /** Comprime los streams del PDF. Desactivarlo solo sirve para inspeccionar el contenido (p. ej. en tests). */
  compress?: boolean;
}
