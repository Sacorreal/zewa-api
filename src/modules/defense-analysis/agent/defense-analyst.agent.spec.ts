import type { LlmStructuredRequest } from '../../../shared/ai';
import type { AgentContextComposer } from '../../ai-context/agent-context/agent-context.composer';
import {
  type ContextDocumentRef,
  ContextLayerScope,
} from '../../ai-context/agent-context/agent-context.types';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { DefenseStage } from '../defense-stage';
import type { DefenseCaseFile } from '../case-file/defense-case-file';
import { DefenseAnalystAgent } from './defense-analyst.agent';
import { DefenseOutcome } from './defense-concept';
import { conceptFixture } from './defense-concept.fixtures';
import { DefenseSourceRole } from './defense-sources';

const TENANT_ID = '3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f';

const ref = (
  id: string,
  contentType = 'application/pdf',
): ContextDocumentRef => ({
  id,
  name: `Documento ${id}`,
  fileName: `${id}.pdf`,
  contentType,
  sizeBytes: 3,
  read: () => Promise.resolve(Buffer.from(id)),
});

const caseFile: DefenseCaseFile = {
  processId: 'proceso-1',
  processType: SanctionProcessType.AssemblyParticipation,
  processCode: 'LP-IPA-T3101-2026-1',
  stage: DefenseStage.Defense,
  processContext: { kind: 'ASSEMBLY', referenceId: 'asamblea-1' },
  respondent: { name: 'Ana Gómez', capacity: 'propietario' },
  unitLocation: 'Torre 3 - Apartamento 101',
  matter: ['Asamblea: ASM-2026-001, celebrada el 2026-03-15'],
  allegation: 'No asistió ni otorgó poder.',
  notifiedAt: new Date('2026-03-20T15:00:00Z'),
  submittedAt: new Date('2026-03-25T15:00:00Z'),
  statement: 'Estaba incapacitada.',
  caseEvidence: [],
  evidence: [ref('incapacidad'), ref('audio', 'audio/mpeg')],
};

describe('DefenseAnalystAgent', () => {
  const compose = jest.fn();
  const generateStructured = jest.fn();
  const agent = new DefenseAnalystAgent(
    { compose } as unknown as AgentContextComposer,
    { generateStructured },
  );

  beforeEach(() => {
    jest.clearAllMocks();
    compose.mockResolvedValue({
      layers: [
        {
          scope: ContextLayerScope.Platform,
          title: 'ZEWA',
          documents: [ref('ley675')],
        },
        {
          scope: ContextLayerScope.Tenant,
          title: 'Conjunto',
          documents: [ref('reglamento')],
        },
        {
          scope: ContextLayerScope.Process,
          title: 'Asamblea',
          documents: [ref('convocatoria')],
        },
      ],
    });
    generateStructured.mockResolvedValue({
      output: conceptFixture({
        citations: [{ ...conceptFixture().citations[0], documentLabel: 'D3' }],
      }),
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
  });

  it('pide el contexto de la asamblea del expediente, no otra', async () => {
    await agent.analyze(TENANT_ID, caseFile);

    expect(compose).toHaveBeenCalledWith({
      tenantId: TENANT_ID,
      process: { kind: 'ASSEMBLY', referenceId: 'asamblea-1' },
    });
  });

  it('etiqueta normas (D) y pruebas (P) y deja constancia de lo no legible', async () => {
    const result = await agent.analyze(TENANT_ID, caseFile);

    expect(
      result.sources.map(({ label, role, documentId, omission }) => ({
        label,
        role,
        documentId,
        omission,
      })),
    ).toEqual([
      {
        label: 'D1',
        role: DefenseSourceRole.Platform,
        documentId: 'ley675',
        omission: null,
      },
      {
        label: 'D2',
        role: DefenseSourceRole.Tenant,
        documentId: 'reglamento',
        omission: null,
      },
      {
        label: 'D3',
        role: DefenseSourceRole.Assembly,
        documentId: 'convocatoria',
        omission: null,
      },
      {
        label: 'P1',
        role: DefenseSourceRole.Evidence,
        documentId: 'incapacidad',
        omission: null,
      },
      {
        label: 'P2',
        role: DefenseSourceRole.Evidence,
        documentId: 'audio',
        omission: 'UNSUPPORTED_FORMAT',
      },
    ]);
  });

  it('entrega al modelo el expediente, los documentos y el esquema', async () => {
    await agent.analyze(TENANT_ID, caseFile);

    const [request] = generateStructured.mock.calls[0] as [
      LlmStructuredRequest,
    ];
    const texts = request.content.flatMap((part) =>
      part.type === 'text' ? [part.text] : [],
    );
    expect(request.schema.name).toBe('defense_concept');
    expect(texts[0]).toContain('Torre 3 - Apartamento 101');
    expect(texts[0]).toContain('ASM-2026-001, celebrada el 2026-03-15');
    expect(
      texts.some(
        (text) => text.startsWith('[P2]') && text.includes('NO DISPONIBLE'),
      ),
    ).toBe(true);
    expect(texts.at(-1)).toContain('Estaba incapacitada.');
    expect(request.content.filter(({ type }) => type === 'pdf')).toHaveLength(
      4,
    );
  });

  it('verifica la respuesta: una prueba ilegible deja el concepto sin recomendación', async () => {
    const result = await agent.analyze(TENANT_ID, caseFile);

    expect(result.concept.outcome).toBe(DefenseOutcome.Inconclusive);
    expect(result.concept.citations[0].documentId).toBe('convocatoria');
    expect(result).toMatchObject({
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
  });

  it('en convivencia no pide capa de proceso y rotula primero las pruebas del hecho', async () => {
    const coexistence: DefenseCaseFile = {
      ...caseFile,
      processType: SanctionProcessType.Coexistence,
      processCode: 'LP-PSC-3101-2026-1',
      processContext: null,
      respondent: { name: 'Pedro Silva', capacity: 'arrendatario' },
      matter: [
        'Hecho: 18 de noviembre de 2026, a las 11:30 p. m., en el balcón',
      ],
      caseEvidence: [ref('minuta')],
      evidence: [ref('descargo')],
    };
    await agent.analyze(TENANT_ID, coexistence);

    expect(compose).toHaveBeenCalledWith({ tenantId: TENANT_ID });
    const [request] = generateStructured.mock.calls[0] as [
      LlmStructuredRequest,
    ];
    const texts = request.content.flatMap((part) =>
      part.type === 'text' ? [part.text] : [],
    );
    expect(request.system).toContain('proceso sancionatorio de convivencia');
    expect(texts[0]).toContain('- Arrendatario: Pedro Silva');
    expect(texts[0]).toContain('- Hecho: 18 de noviembre de 2026');
    const caseEvidence = texts.findIndex((text) =>
      text.includes('Pruebas del expediente aportadas por la administración'),
    );
    expect(texts[caseEvidence + 1]).toMatch(/^\[P1\] Documento minuta/);
    expect(
      texts.some((text) => text.startsWith('[P2] Documento descargo')),
    ).toBe(true);
    expect(texts.at(-1)).toContain('del arrendatario');
  });
});
