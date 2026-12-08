import { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import { IPA_TEMPLATES } from './pdf-templates/ipa-templates';
import { renderSanctionPdf } from './render-sanction-pdf';
import {
  MissingTemplateVariablesError,
  TEMPLATE_VARIABLES,
  type TemplateValues,
} from './template-variables';

/** Un valor para cada variable del catálogo. */
const ALL_VALUES = Object.fromEntries(
  Object.keys(TEMPLATE_VARIABLES).map((key) => [key, `valor de ${key}`]),
) as TemplateValues;

describe('plantillas PDF del flujo IPA', () => {
  it.each(Object.values(SanctionDocumentKind))(
    'genera %s sin corchetes',
    async (kind) => {
      const template = IPA_TEMPLATES[kind]!;
      expect(template).toBeDefined();
      const { content, variables } = await renderSanctionPdf(
        template,
        ALL_VALUES,
        null,
      );
      expect(content.subarray(0, 5).toString()).toBe('%PDF-');
      expect(Object.keys(variables).sort()).toEqual(
        [...new Set(template.variables)].sort(),
      );
    },
  );

  it('no genera el documento si falta una variable', async () => {
    const values = { ...ALL_VALUES, defenseDeadline: null };
    await expect(
      renderSanctionPdf(IPA_TEMPLATES.SUMMONS!, values, null),
    ).rejects.toThrow(MissingTemplateVariablesError);
  });
});
