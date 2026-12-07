import {
  type LabeledSource,
  SourceRole,
} from '../../ai-context/agent-kit/labeled-sources';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  FineBase,
  FineModifierKind,
  FineSanctionKind,
  FineUnit,
} from '../rules/fine-rule';
import type {
  FineScheduleProposalOutput,
  ProposedFineRule,
} from './fine-schedule-proposal';
import { normalizeRuleKey, verifyScheduleProposal } from './schedule-guards';

const SOURCES: LabeledSource[] = [
  {
    label: 'D1',
    role: SourceRole.Tenant,
    documentId: 'reglamento',
    name: 'Reglamento',
    fileName: 'r.pdf',
    omission: null,
  },
  {
    label: 'D2',
    role: SourceRole.Assembly,
    documentId: 'convocatoria',
    name: 'Convocatoria (ASM-2027-001)',
    fileName: 'c.pdf',
    omission: null,
  },
];

const cite = (documentLabel: string) => ({
  documentLabel,
  article: '8',
  numeral: null,
  page: null,
  excerpt: 'Multa de una cuota.',
});

const rule = (overrides: Partial<ProposedFineRule> = {}): ProposedFineRule => ({
  key: 'ipa',
  processType: SanctionProcessType.AssemblyParticipation,
  conductName: null,
  conductDescription: null,
  sanctionKind: FineSanctionKind.Pecuniary,
  nonPecuniaryMeasure: null,
  base: FineBase.MonthlyFee,
  steps: [{ fromOccurrence: 1, value: 1, unit: FineUnit.Installments }],
  recidivism: { windowMonths: null, subject: null, scope: null },
  modifiers: [],
  cap: { value: null, unit: null },
  rounding: { mode: null, multiple: null },
  citations: [cite('D1')],
  ...overrides,
});

const output = (rules: ProposedFineRule[]): FineScheduleProposalOutput => ({
  summary: 'Resumen.',
  rules,
  gaps: [],
  ambiguities: [],
  conflicts: [
    {
      ruleKey: 'ipa',
      description: 'El manual dice otra cosa.',
      citations: [cite('D1'), cite('D7')],
    },
  ],
});

describe('verifyScheduleProposal', () => {
  it('descarta citas inexistentes y marca sin verificar las reglas sin cita válida', () => {
    const result = verifyScheduleProposal(
      output([
        rule(),
        rule({
          key: 'Ruido Nocturno',
          processType: SanctionProcessType.Coexistence,
          citations: [cite('D9')],
        }),
      ]),
      SOURCES,
      'TENANT',
    );
    expect(result.rules.map(({ key, verified }) => [key, verified])).toEqual([
      ['ipa', true],
      ['ruido-nocturno', false],
    ]);
    expect(result.conflicts[0].citations).toHaveLength(1);
    expect(result.notices).toEqual(
      expect.arrayContaining([
        expect.stringContaining('«D9»'),
        expect.stringContaining('«D7»'),
      ]),
    );
  });

  it('descarta agravantes sin cita: no pueden inventarse', () => {
    const result = verifyScheduleProposal(
      output([
        rule({
          modifiers: [
            {
              key: 'nocturno',
              label: 'Nocturno',
              kind: FineModifierKind.Aggravating,
              percent: 25,
              citations: [cite('D1')],
            },
            {
              key: 'inventado',
              label: 'Inventado',
              kind: FineModifierKind.Aggravating,
              percent: 50,
              citations: [],
            },
          ],
        }),
      ]),
      SOURCES,
      'TENANT',
    );
    expect(result.rules[0].modifiers.map(({ key }) => key)).toEqual([
      'nocturno',
    ]);
    expect(result.adjustments).toEqual([
      expect.stringContaining('«Inventado»'),
    ]);
  });

  it('en la tabla de una asamblea solo deja la regla IPA que cita sus documentos', () => {
    const result = verifyScheduleProposal(
      output([
        rule(),
        rule({ key: 'ipa-asamblea', citations: [cite('D2')] }),
        rule({
          key: 'ruido',
          processType: SanctionProcessType.Coexistence,
          citations: [cite('D2')],
        }),
      ]),
      SOURCES,
      'ASSEMBLY',
    );
    expect(result.rules.map(({ key }) => key)).toEqual(['ipa-asamblea']);
    expect(result.adjustments).toHaveLength(2);
  });

  it('normaliza claves y evita repetidas', () => {
    expect(normalizeRuleKey('Ruido Nocturno (Art. 5)')).toBe(
      'ruido-nocturno-art-5',
    );
    const result = verifyScheduleProposal(
      output([rule(), rule()]),
      SOURCES,
      'TENANT',
    );
    expect(result.rules.map(({ key }) => key)).toEqual(['ipa', 'ipa-2']);
  });
});
