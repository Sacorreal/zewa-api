import { generatePdf } from '../../utils/pdf';
import {
  signedFooter,
  type SanctionPdfTemplate,
} from './pdf-templates/pdf-template';
import {
  resolveTemplateVariables,
  type TemplateValues,
} from './template-variables';

export interface RenderedSanctionPdf {
  content: Buffer;
  /** Variables con que se generó (se guardan con el documento). */
  variables: Record<string, string>;
}

/**
 * Genera el PDF de un acto: resuelve sus variables (si falta alguna, lanza
 * `MissingTemplateVariablesError`), con el logo del conjunto si lo tiene y el
 * pie de firma electrónica en todas las páginas.
 */
export async function renderSanctionPdf(
  template: SanctionPdfTemplate,
  values: TemplateValues,
  logo: Buffer | null,
): Promise<RenderedSanctionPdf> {
  const variables = resolveTemplateVariables(template.variables, values);
  const content = await generatePdf({
    title: template.title.toUpperCase(),
    logo: logo ? { image: logo, width: 80 } : undefined,
    metadata: { author: variables.tenantName, subject: template.title },
    blocks: template.blocks(variables),
    footer: signedFooter(
      variables.tenantName ?? values.tenantName ?? '',
      template.signer,
    ),
  });
  return { content, variables };
}
