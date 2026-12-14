import { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import { IPA_TEMPLATES } from './pdf-templates/ipa-templates';
import {
  DocumentSigner,
  type SanctionTemplateSet,
} from './pdf-templates/pdf-template';
import { PSC_TEMPLATES } from './pdf-templates/psc-templates';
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

/** Actos propios de PSC: el flujo IPA no los expide. */
const PSC_ONLY: readonly SanctionDocumentKind[] = [
  SanctionDocumentKind.PscOpeningOrder,
  SanctionDocumentKind.ClosureMeasureFulfilled,
  SanctionDocumentKind.ConciliationInvitation,
  SanctionDocumentKind.ClosureConciliated,
];

const rendersEveryTemplate = (
  templates: SanctionTemplateSet,
  kinds: readonly SanctionDocumentKind[],
) =>
  it.each(kinds)('genera %s sin corchetes', async (kind) => {
    const template = templates[kind]!;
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
  });

describe('plantillas PDF del flujo PSC', () => {
  rendersEveryTemplate(PSC_TEMPLATES, [
    ...PSC_ONLY,
    SanctionDocumentKind.Summons,
    SanctionDocumentKind.SanctionResolutionWithDefense,
    SanctionDocumentKind.SanctionResolutionWithoutDefense,
    SanctionDocumentKind.NoSanctionResolution,
    SanctionDocumentKind.AppealDismissed,
    SanctionDocumentKind.AppealGranted,
    SanctionDocumentKind.ClosureExpiredTerms,
    SanctionDocumentKind.ClosureRevoked,
    SanctionDocumentKind.ClosurePaid,
    SanctionDocumentKind.AccountingOrder,
  ]);

  it('la orden de cargue PSC identifica al sancionado y la conducta', () => {
    expect(
      PSC_TEMPLATES[SanctionDocumentKind.AccountingOrder]!.variables,
    ).toEqual(
      expect.arrayContaining([
        'respondentNames',
        'conduct',
        'sanctionAmountInWords',
        'sanctionEquivalence',
      ]),
    );
  });
});

describe('actos de la conciliación previa', () => {
  it.each([
    SanctionDocumentKind.ConciliationInvitation,
    SanctionDocumentKind.ClosureConciliated,
  ])('%s lo firma el comité de convivencia', (kind) => {
    expect(PSC_TEMPLATES[kind]!.signer).toBe(DocumentSigner.Committee);
  });

  it('la invitación identifica a las partes, la audiencia y la fecha límite', () => {
    expect(
      PSC_TEMPLATES[SanctionDocumentKind.ConciliationInvitation]!.variables,
    ).toEqual(
      expect.arrayContaining([
        'conciliationParties',
        'conciliationBasis',
        'conciliationHearingDate',
        'conciliationHearingTime',
        'conciliationHearingPlace',
        'conciliationDeadline',
      ]),
    );
  });
});

describe('resoluciones PSC (CA-15)', () => {
  const RESOLUTIONS = [
    SanctionDocumentKind.SanctionResolutionWithDefense,
    SanctionDocumentKind.SanctionResolutionWithoutDefense,
    SanctionDocumentKind.NoSanctionResolution,
  ];

  it.each(RESOLUTIONS)(
    '%s exige el concepto, el acta, la sesión y la facultad del Consejo',
    (kind) => {
      expect(PSC_TEMPLATES[kind]!.variables).toEqual(
        expect.arrayContaining([
          'councilConcept',
          'councilMinutesNumber',
          'councilSessionDate',
          'councilAuthorityBasis',
        ]),
      );
    },
  );

  it('sin concepto no se genera la resolución sin descargos', async () => {
    await expect(
      renderSanctionPdf(
        PSC_TEMPLATES.SANCTION_RESOLUTION_WITHOUT_DEFENSE!,
        { ...ALL_VALUES, councilConcept: null },
        null,
      ),
    ).rejects.toThrow(MissingTemplateVariablesError);
  });
});

describe('plantillas PDF del flujo IPA', () => {
  rendersEveryTemplate(
    IPA_TEMPLATES,
    Object.values(SanctionDocumentKind).filter(
      (kind) => !PSC_ONLY.includes(kind),
    ),
  );

  it('no genera el documento si falta una variable', async () => {
    const values = { ...ALL_VALUES, defenseDeadline: null };
    await expect(
      renderSanctionPdf(IPA_TEMPLATES.SUMMONS!, values, null),
    ).rejects.toThrow(MissingTemplateVariablesError);
  });
});
