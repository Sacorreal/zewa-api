import {
  type LabeledSource,
  SourceRole,
} from '../../ai-context/agent-kit/labeled-sources';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  ConciliationRequirement,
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
  base: FineBase.MonthlyFee,
  steps: [
    {
      fromOccurrence: 1,
      value: 1,
      unit: FineUnit.Installments,
      measureDescription: null,
      measureExecution: null,
    },
  ],
  recidivism: { windowMonths: null, subject: null, scope: null },
  modifiers: [],
  cap: { value: null, unit: null },
  rounding: { mode: null, multiple: null },
  citations: [cite('D1')],
  conciliation: {
    requirement: null,
    onlyWithAffectedParty: false,
    upToOccurrence: null,
    citations: [],
  },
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

  it('verifica las citas de la conciliación y avisa si una exigencia queda sin cita', () => {
    const result = verifyScheduleProposal(
      output([
        rule({
          key: 'ruido',
          processType: SanctionProcessType.Coexistence,
          conciliation: {
            requirement: ConciliationRequirement.Required,
            onlyWithAffectedParty: true,
            upToOccurrence: 1,
            citations: [cite('D1')],
          },
        }),
        rule({
          key: 'parqueo',
          processType: SanctionProcessType.Coexistence,
          conciliation: {
            requirement: ConciliationRequirement.Required,
            onlyWithAffectedParty: false,
            upToOccurrence: null,
            citations: [cite('D9')],
          },
        }),
      ]),
      SOURCES,
      'TENANT',
    );
    const [noise, parking] = result.rules;
    expect(noise.conciliation).toMatchObject({
      requirement: ConciliationRequirement.Required,
      onlyWithAffectedParty: true,
      upToOccurrence: 1,
      citations: [{ documentLabel: 'D1', documentId: 'reglamento' }],
    });
    expect(parking.conciliation.citations).toEqual([]);
    expect(result.notices).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          '«parqueo» exige la conciliación previa sin cita válida',
        ),
      ]),
    );
  });

  it('quita la exigencia de conciliación de la regla IPA', () => {
    const result = verifyScheduleProposal(
      output([
        rule({
          conciliation: {
            requirement: ConciliationRequirement.Required,
            onlyWithAffectedParty: false,
            upToOccurrence: null,
            citations: [cite('D1')],
          },
        }),
      ]),
      SOURCES,
      'TENANT',
    );
    expect(result.rules[0].conciliation.requirement).toBeNull();
    expect(result.adjustments).toEqual([
      expect.stringContaining('solo aplica a conductas de convivencia'),
    ]);
  });
});
