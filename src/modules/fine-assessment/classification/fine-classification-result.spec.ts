import {
  type LabeledSource,
  SourceRole,
} from '../../ai-context/agent-kit/labeled-sources';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { FineModifierKind } from '../rules/fine-rule';
import { ipaRule } from '../rules/fine-rule.fixtures';
import {
  ClassificationOutcome,
  type FineClassificationOutput,
  parseFineClassification,
  verifyClassification,
} from './fine-classification-result';

const CATALOG = [
  ipaRule({
    key: 'ruido',
    processType: SanctionProcessType.Coexistence,
    conduct: { name: 'Ruido', description: 'Ruido excesivo.' },
    modifiers: [
      {
        key: 'nocturno',
        label: 'Nocturno',
        kind: FineModifierKind.Aggravating,
        percent: 25,
        citations: [],
      },
    ],
  }),
  ipaRule({
    key: 'mascotas',
    processType: SanctionProcessType.Coexistence,
    conduct: { name: 'Mascotas', description: 'Mascotas sin correa.' },
  }),
];

const SOURCES: LabeledSource[] = [
  {
    label: 'D1',
    role: SourceRole.Tenant,
    documentId: 'manual',
    name: 'Manual',
    fileName: 'm.pdf',
    omission: null,
  },
  {
    label: 'P1',
    role: SourceRole.Evidence,
    documentId: 'video',
    name: 'Video',
    fileName: 'v.pdf',
    omission: null,
  },
];

const output = (
  overrides: Partial<FineClassificationOutput> = {},
): FineClassificationOutput => ({
  outcome: ClassificationOutcome.Classified,
  conductKey: 'ruido',
  explanation: 'Ruido a la 1 a. m.',
  modifiers: [
    { key: 'nocturno', evidenceLabels: ['P1'], explanation: 'Hora del video.' },
  ],
  alternatives: [{ conductKey: 'mascotas', difference: 'Ladridos.' }],
  citations: [
    {
      documentLabel: 'D1',
      article: '12',
      numeral: null,
      page: null,
      excerpt: 'Ruido.',
    },
  ],
  issues: [],
  ...overrides,
});

describe('verifyClassification', () => {
  it('conserva una clasificación respaldada', () => {
    const result = verifyClassification(output(), CATALOG, SOURCES);
    expect(result.outcome).toBe(ClassificationOutcome.Classified);
    expect(result.modifiers).toHaveLength(1);
    expect(result.alternatives).toHaveLength(1);
    expect(result.adjustments).toEqual([]);
  });

  it('una conducta fuera del catálogo no se clasifica', () => {
    const result = verifyClassification(
      output({ conductKey: 'parqueo' }),
      CATALOG,
      SOURCES,
    );
    expect(result.outcome).toBe(ClassificationOutcome.Inconclusive);
    expect(result.conductKey).toBeNull();
    expect(result.issues.map(({ kind }) => kind)).toContain('UNKNOWN_CONDUCT');
  });

  it('descarta agravantes sin prueba recibida o ajenos a la conducta', () => {
    const result = verifyClassification(
      output({
        modifiers: [
          {
            key: 'nocturno',
            evidenceLabels: ['P9'],
            explanation: 'Sin prueba.',
          },
          {
            key: 'reincidente',
            evidenceLabels: ['P1'],
            explanation: 'No existe.',
          },
        ],
      }),
      CATALOG,
      SOURCES,
    );
    expect(result.modifiers).toEqual([]);
    expect(result.adjustments).toHaveLength(2);
  });

  it('sin cita normativa o con pruebas ilegibles el resultado no es definitivo', () => {
    expect(
      verifyClassification(output({ citations: [] }), CATALOG, SOURCES).outcome,
    ).toBe(ClassificationOutcome.Inconclusive);
    const unreadable: LabeledSource[] = [
      SOURCES[0],
      { ...SOURCES[1], omission: 'UNREADABLE' as never },
    ];
    const result = verifyClassification(output(), CATALOG, unreadable);
    expect(result.outcome).toBe(ClassificationOutcome.Inconclusive);
    expect(result.issues.map(({ kind }) => kind)).toContain(
      'UNREADABLE_EVIDENCE',
    );
  });

  it('valida la salida del modelo', () => {
    expect(parseFineClassification(output())).toEqual(output());
    expect(() =>
      parseFineClassification({ ...output(), outcome: 'OTRO' }),
    ).toThrow('outcome');
  });
});
