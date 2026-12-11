import { pscRule } from '../fine-assessment/rules/fine-rule.fixtures';
import { FineModifierKind } from '../fine-assessment/rules/fine-rule';
import {
  describeRespondentCapacity,
  RespondentCapacity,
} from '../sanction-cases/respondent-capacity';
import { IncidentTimeKind } from './incident-time';
import {
  OffenderCapacity,
  PscEvidenceKind,
  ReportSource,
} from './psc-incident';
import {
  describeEvidence,
  describeModifiers,
  describeNextStep,
  describePrecedents,
  type PscOpeningInput,
  pscOpeningValues,
} from './psc-template-values';

const citation = {
  documentLabel: 'D1',
  documentId: '00000000-0000-4000-8000-000000000001',
  documentName: 'Manual de convivencia',
  article: '20',
  numeral: '2',
  page: null,
  excerpt: 'El comité concilia.',
};

const input = (overrides: Partial<PscOpeningInput> = {}): PscOpeningInput => ({
  unitLocation: 'Torre 3 - Apartamento 101',
  incident: {
    occurredOn: '2026-01-18',
    timeKind: IncidentTimeKind.Range,
    timeFrom: '01:00',
    timeTo: '03:00',
    place: 'balcón del apartamento',
    reportSource: ReportSource.Security,
    reportSourceOther: null,
    offenderCapacity: OffenderCapacity.Lessee,
    description: 'Música a alto volumen.',
    councilAuthority: {
      document: 'Reglamento de Propiedad Horizontal',
      article: '45',
      numeral: '3',
    },
  },
  evidence: [],
  respondents: { capacity: RespondentCapacity.Lessee, names: ['Ana Ruiz'] },
  rule: pscRule(),
  modifierKeys: [],
  precedents: [],
  previousProcessCode: null,
  conciliation: { required: false, reason: 'No se exige.', citations: [] },
  ...overrides,
});

describe('variables del auto de apertura PSC', () => {
  it('redacta el hecho, la conducta y la norma sin datos de quien reporta', () => {
    const values = pscOpeningValues(input());
    expect(values).toMatchObject({
      councilAuthorityBasis:
        'Reglamento de Propiedad Horizontal, artículo 45, numeral 3',
      occurredOn: '18 de enero de 2026',
      reportSource: 'el personal de vigilancia',
      offenderCapacity: 'el arrendatario',
      respondentNames: 'Ana Ruiz',
      respondentCapacity: 'arrendatario',
      conduct: 'Ruido excesivo',
      infringedRule: 'Manual de convivencia, artículo 32, numeral 4',
      appliedModifiers: 'No se aplicaron agravantes ni atenuantes.',
    });
    expect(values.occurredTime).toContain('entre');
  });

  it('relaciona las pruebas numeradas o explica que no las hay', () => {
    expect(describeEvidence([], 'la Administración')).toBe(
      'No se aportaron pruebas documentales; el hecho se sustenta en el reporte de la Administración.',
    );
    expect(
      describeEvidence(
        [
          {
            kind: PscEvidenceKind.SecurityLog,
            description: 'Minuta del 18 de enero, folio 23',
            fileName: 'minuta.pdf',
          },
          {
            kind: PscEvidenceKind.Photo,
            description: 'Foto del balcón',
            fileName: 'foto.jpg',
          },
        ],
        'la Administración',
      ),
    ).toBe(
      'P1. Minuta de vigilancia: Minuta del 18 de enero, folio 23 (PDF).\nP2. Registro fotográfico: Foto del balcón (JPG).',
    );
  });

  it('nombra la calidad del responsable en singular o plural', () => {
    expect(
      describeRespondentCapacity({
        capacity: RespondentCapacity.Owner,
        names: ['A', 'B'],
      }),
    ).toBe('propietarios');
  });

  it('describe los agravantes y atenuantes confirmados', () => {
    const rule = pscRule({
      modifiers: [
        {
          key: 'nocturno',
          label: 'Horario nocturno',
          kind: FineModifierKind.Aggravating,
          percent: 20,
          citations: [],
        },
        {
          key: 'confesion',
          label: 'Aceptación del hecho',
          kind: FineModifierKind.Mitigating,
          percent: 10,
          citations: [],
        },
      ],
    });
    expect(describeModifiers(rule, ['nocturno', 'confesion'])).toBe(
      'Se tienen en cuenta las siguientes circunstancias: agravante «Horario nocturno» (+20 %) y atenuante «Aceptación del hecho» (−10 %).',
    );
  });

  it('resume los antecedentes en firme y la multa sucesiva', () => {
    expect(describePrecedents([], null)).toBe(
      'No se registran antecedentes en firme que se tengan en cuenta para la reincidencia.',
    );
    expect(
      describePrecedents(
        [
          {
            code: 'CRL-PSC-3101-2026-1',
            occurredOn: '2026-01-02',
            resolutionNumber: 'RES-2026-004',
            resolutionIssuedOn: '2026-02-10',
          },
        ],
        'CRL-PSC-3101-2026-1',
      ),
    ).toBe(
      'Se registran los siguientes antecedentes en firme dentro de la ventana de reincidencia: CRL-PSC-3101-2026-1, Resolución RES-2026-004 del 10 de febrero de 2026. Este expediente corresponde a la persistencia del incumplimiento sancionado en el expediente CRL-PSC-3101-2026-1.',
    );
  });

  it('ordena la citación o remite al comité según la decisión de conciliación', () => {
    expect(
      describeNextStep({ required: false, reason: '', citations: [] }),
    ).toMatch(/^ORDENAR la citación a descargos/);
    expect(
      describeNextStep({ required: true, reason: '', citations: [citation] }),
    ).toBe(
      'REMITIR el caso al Comité de Convivencia para la conciliación previa exigida por Manual de convivencia, artículo 20, numeral 2, antes de la citación a descargos.',
    );
  });

  it('sin citas de la regla, usa su fundamento en texto', () => {
    const values = pscOpeningValues(
      input({ rule: pscRule({ citations: [], basis: 'Acuerdo de asamblea' }) }),
    );
    expect(values.infringedRule).toBe('Acuerdo de asamblea');
  });
});
