import { DocumentOmission, LlmInvalidOutputError } from '../../../shared/ai';
import { verifyConcept } from './concept-guards';
import { DefenseOutcome } from './defense-concept';
import {
  conceptFixture,
  SOURCES,
  sourceFixture,
} from './defense-concept.fixtures';
import { DefenseSourceRole } from './defense-sources';
import { parseDefenseConcept } from './parse-defense-concept';

describe('verifyConcept', () => {
  it('resuelve citas y evaluaciones contra los documentos entregados', () => {
    const verified = verifyConcept(conceptFixture(), SOURCES);

    expect(verified.outcome).toBe(DefenseOutcome.NotRecommendSanction);
    expect(verified.citations[0]).toMatchObject({
      documentLabel: 'D1',
      documentId: 'id-D1',
      documentName: 'Documento D1',
      article: 'Artículo 12',
    });
    expect(verified.evidenceAssessments[0]).toMatchObject({
      evidenceLabel: 'P1',
      documentId: 'id-P1',
    });
    expect(verified.issues).toEqual([]);
    expect(verified.adjustments).toEqual([]);
  });

  it('descarta citas inventadas o a pruebas y deja el concepto sin recomendación', () => {
    const verified = verifyConcept(
      conceptFixture({
        citations: [
          { ...conceptFixture().citations[0], documentLabel: 'D9' },
          { ...conceptFixture().citations[0], documentLabel: 'P1' },
        ],
      }),
      SOURCES,
    );

    expect(verified.citations).toEqual([]);
    expect(verified.issues.map(({ kind }) => kind)).toEqual([
      'UNVERIFIED_CITATION',
      'UNVERIFIED_CITATION',
      'NO_NORMATIVE_SOURCES',
    ]);
    expect(verified.outcome).toBe(DefenseOutcome.Inconclusive);
    expect(verified.comment).toMatch(/^Concepto: NO es posible emitir/);
    expect(verified.adjustments[0]).toContain('NOT_RECOMMEND_SANCTION');
  });

  it('una prueba ilegible impide recomendar, aunque el modelo concluya', () => {
    const verified = verifyConcept(
      conceptFixture({ outcome: DefenseOutcome.RecommendSanction }),
      [
        ...SOURCES,
        sourceFixture(
          'P2',
          DefenseSourceRole.Evidence,
          DocumentOmission.UnsupportedFormat,
        ),
      ],
    );

    expect(verified.outcome).toBe(DefenseOutcome.Inconclusive);
    expect(verified.issues).toEqual([
      expect.objectContaining({ kind: 'UNREADABLE_EVIDENCE' }),
    ]);
  });

  it('un documento normativo no legible no se puede citar, pero no bloquea por sí solo', () => {
    const verified = verifyConcept(conceptFixture(), [
      sourceFixture('D1', DefenseSourceRole.Tenant),
      sourceFixture(
        'D2',
        DefenseSourceRole.Assembly,
        DocumentOmission.OverBudget,
      ),
      sourceFixture('P1', DefenseSourceRole.Evidence),
    ]);

    expect(verified.outcome).toBe(DefenseOutcome.NotRecommendSanction);
  });

  it('con situaciones pendientes del modelo nunca queda una recomendación definitiva', () => {
    const verified = verifyConcept(
      conceptFixture({
        outcome: DefenseOutcome.RecommendSanction,
        issues: [{ kind: 'CONTRADICTION', description: 'Fechas distintas.' }],
      }),
      SOURCES,
    );

    expect(verified.outcome).toBe(DefenseOutcome.Inconclusive);
  });

  it('descarta evaluaciones de documentos que no son pruebas', () => {
    const verified = verifyConcept(
      conceptFixture({
        evidenceAssessments: [
          { ...conceptFixture().evidenceAssessments[0], evidenceLabel: 'D1' },
        ],
      }),
      SOURCES,
    );

    expect(verified.evidenceAssessments).toEqual([]);
    expect(verified.adjustments).toHaveLength(1);
  });
});

describe('parseDefenseConcept', () => {
  it('acepta un concepto válido', () => {
    const concept = conceptFixture();
    expect(parseDefenseConcept(JSON.parse(JSON.stringify(concept)))).toEqual(
      concept,
    );
  });

  it('rechaza un resultado fuera del catálogo', () => {
    expect(() =>
      parseDefenseConcept({ ...conceptFixture(), outcome: 'TAL_VEZ' }),
    ).toThrow(LlmInvalidOutputError);
  });

  it('rechaza una evaluación a la que le falta un criterio', () => {
    const concept = conceptFixture();
    const criteria: Record<string, unknown> = {
      ...concept.evidenceAssessments[0].criteria,
    };
    delete criteria.integrity;

    expect(() =>
      parseDefenseConcept({
        ...concept,
        evidenceAssessments: [{ evidenceLabel: 'P1', criteria }],
      }),
    ).toThrow('integrity');
  });

  it('rechaza tipos de situación que solo puede agregar el sistema', () => {
    expect(() =>
      parseDefenseConcept({
        ...conceptFixture(),
        issues: [{ kind: 'UNVERIFIED_CITATION', description: 'x' }],
      }),
    ).toThrow(LlmInvalidOutputError);
  });
});
