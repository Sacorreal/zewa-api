export { canEmbedPng, generatePdf } from './generate-pdf';
export {
  countPdfPages,
  InvalidPdfError,
  mergePdfs,
  type PdfSource,
} from './merge-pdfs';
export type {
  GeneratePdfOptions,
  PdfBlock,
  PdfDocumentDefinition,
  PdfLogo,
  PdfMetadata,
  PdfPageSize,
  PdfSignatureBlock,
} from './pdf.types';
