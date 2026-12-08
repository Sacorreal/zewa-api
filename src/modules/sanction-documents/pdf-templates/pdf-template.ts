import type { PdfBlock } from '../../../utils/pdf';
import type { SanctionDocumentKind } from '../../sanction-cases/entities/sanction-document.entity';
import type {
  ResolvedVariables,
  TemplateVariable,
} from '../template-variables';

/**
 * Plantilla PDF de un acto del expediente: declara sus variables y arma los
 * bloques con los valores ya resueltos (nunca con corchetes).
 */
export interface SanctionPdfTemplate<
  K extends TemplateVariable = TemplateVariable,
> {
  kind: SanctionDocumentKind;
  title: string;
  variables: readonly K[];
  blocks: (values: ResolvedVariables<K>) => PdfBlock[];
}

/** Ayuda a inferir las claves de cada plantilla. */
export const defineTemplate = <K extends TemplateVariable>(
  template: SanctionPdfTemplate<K>,
): SanctionPdfTemplate => template;

/** Plantillas por tipo de acto; cada flujo (IPA, PSC) tiene su juego. */
export type SanctionTemplateSet = Partial<
  Record<SanctionDocumentKind, SanctionPdfTemplate>
>;

export const heading = (text: string, level: 1 | 2 | 3 = 2): PdfBlock => ({
  type: 'heading',
  text,
  level,
});

export const text = (value: string, bold = false): PdfBlock => ({
  type: 'paragraph',
  text: value,
  align: 'justify',
  bold,
});

export const fields = (
  ...items: [label: string, value: string][]
): PdfBlock => ({
  type: 'fields',
  items: items.map(([label, value]) => ({ label, value })),
});

export const signature = (...lines: string[]): PdfBlock[] => [
  { type: 'spacer', lines: 1 },
  ...lines.map((line) => text(line, true)),
];

/** Pie de todos los documentos: los firma el Consejo de Administración. */
export const signedFooter = (tenantName: string): string =>
  `Documento firmado electrónicamente por el Consejo de Administración de ${tenantName}.`;
