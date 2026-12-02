import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import type { ContextDocumentRef } from '../src/modules/ai-context/agent-context/agent-context.types';
import { conceptFixture } from '../src/modules/defense-analysis/agent/defense-concept.fixtures';
import {
  type DefenseCaseFile,
  DefenseCaseFileSource,
} from '../src/modules/defense-analysis/case-file/defense-case-file';
import { DefenseCaseFileRegistry } from '../src/modules/defense-analysis/case-file/defense-case-file.registry';
import { SanctionProcessType } from '../src/modules/sanction-processes/entities/sanction-process.entity';
import { LlmRequestError } from '../src/shared/ai';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type {
  FakeLlmProvider,
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import type { StructureBody } from './utils/structure';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
  code: 'LP',
};
const ROBLES = {
  name: 'Conjunto Los Robles',
  taxId: '800197268-4',
  administratorEmail: 'admin@robles.test',
  code: 'ROB',
};

interface AnalysisBody {
  id: string;
  status: string;
  outcome: string | null;
  failureReason: string | null;
  originalComment: string | null;
  currentComment: string | null;
  citations?: { documentLabel: string; documentName: string }[];
  sources: { label: string; role: string; name: string }[];
  revisions: { comment: string }[];
}

const evidenceRef = (body: string): ContextDocumentRef => ({
  id: 'prueba-1',
  name: 'Incapacidad médica',
  fileName: 'incapacidad.pdf',
  contentType: 'application/pdf',
  sizeBytes: Buffer.byteLength(body),
  read: () => Promise.resolve(Buffer.from(body)),
});

/** Expedientes en memoria, por conjunto y proceso (lo que hará el flujo IPA). */
class InMemoryCaseFiles extends DefenseCaseFileSource {
  readonly processType = SanctionProcessType.AssemblyParticipation;
  readonly files = new Map<string, DefenseCaseFile>();

  load(tenantId: string, processId: string) {
    return Promise.resolve(this.files.get(`${tenantId}:${processId}`) ?? null);
  }
}

describe('Analista de descargos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let llm: FakeLlmProvider;
  const caseFiles = new InMemoryCaseFiles();
  let rootToken: string;
  const tenants = { pinos: '', robles: '' };
  const tokens = { pinos: '', robles: '' };
  let assemblyId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const base = (processId: string) =>
    `${API}/tenant/sanction-processes/${processId}`;

  const createActiveClient = async (client: typeof PINOS) => {
    const { body } = await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail)
      .field('code', client.code)
      .attach('structure', Buffer.from('torre;apartamento\n3;101\n3;102'), {
        filename: 'estructura.csv',
        contentType: 'text/csv',
      })
      .expect(201);
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(client.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    const login = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit: client.taxId, password: ADMIN_PASSWORD })
      .expect(200);
    return {
      tenantId: (body as { client: { id: string } }).client.id,
      token: login.body.tokens.accessToken as string,
    };
  };

  const firstUnit = async (token: string) => {
    const { body } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(token))
      .expect(200);
    return (body as StructureBody).sections[0].units[0].id;
  };

  const createProcess = async (type: SanctionProcessType) => {
    const { body } = await http()
      .post(`${API}/tenant/sanction-processes`)
      .set(bearer(tokens.pinos))
      .send({ type, propertyId: await firstUnit(tokens.pinos) })
      .expect(201);
    return body as { id: string; code: string };
  };

  /** Asamblea con su convocatoria: es la capa de contexto propia del proceso. */
  const createAssemblyWithConvocation = async () => {
    const { body: assembly } = await http()
      .post(`${API}/tenant/assemblies`)
      .set(bearer(tokens.pinos))
      .send({ type: 'ORDINARY', heldOn: '2026-03-15' })
      .expect(201);
    const pdf = Buffer.from('%PDF-1.4 convocatoria');
    const { body: target } = await http()
      .post(`${API}/tenant/assemblies/${assembly.id}/documents`)
      .set(bearer(tokens.pinos))
      .send({
        type: 'CONVOCATION',
        fileName: 'convocatoria.pdf',
        contentType: 'application/pdf',
        sizeBytes: pdf.length,
      })
      .expect(201);
    storage.putDirect(target.uploadUrl as string, pdf, 'application/pdf');
    await http()
      .post(
        `${API}/tenant/assemblies/${assembly.id}/documents/${target.id}/confirm`,
      )
      .set(bearer(tokens.pinos))
      .expect(200);
    return assembly.id as string;
  };

  const fileCase = (process: { id: string; code: string }) => {
    caseFiles.files.set(`${tenants.pinos}:${process.id}`, {
      processId: process.id,
      processCode: process.code,
      assembly: { id: assemblyId, code: 'ASM-2026-001', heldOn: '2026-03-15' },
      ownerName: 'Ana Gómez',
      unitLocation: 'Torre 3 - Apartamento 101',
      allegation: 'No asistió ni otorgó poder.',
      notifiedAt: new Date('2026-03-20T15:00:00Z'),
      submittedAt: new Date('2026-03-25T15:00:00Z'),
      statement: 'Estaba incapacitada el día de la asamblea.',
      evidence: [evidenceRef('%PDF-1.4 incapacidad')],
    });
  };

  const getAnalysis = async (processId: string, analysisId: string) =>
    (
      await http()
        .get(`${base(processId)}/defense-analyses/${analysisId}`)
        .set(bearer(tokens.pinos))
        .expect(200)
    ).body as AnalysisBody;

  /** El agente corre por el bus, fuera de la petición: espera a que termine. */
  const waitFinished = async (processId: string, analysisId: string) => {
    const deadline = Date.now() + 3_000;
    for (;;) {
      const analysis = await getAnalysis(processId, analysisId);
      if (analysis.status !== 'RUNNING') return analysis;
      if (Date.now() > deadline) throw new Error('El análisis no terminó');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  const startAnalysis = (processId: string, token = tokens.pinos) =>
    http()
      .post(`${base(processId)}/defense-analyses`)
      .set(bearer(token));

  const analyze = async (processId: string) => {
    const { body } = await startAnalysis(processId).expect(202);
    expect(body).toMatchObject({ status: 'RUNNING' });
    return waitFinished(processId, (body as AnalysisBody).id);
  };

  beforeAll(async () => {
    ({ app, dataSource, email, storage, llm } = await createTestApp());
    app.get(DefenseCaseFileRegistry).register(caseFiles);
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    ({ tenantId: tenants.pinos, token: tokens.pinos } =
      await createActiveClient(PINOS));
    ({ tenantId: tenants.robles, token: tokens.robles } =
      await createActiveClient(ROBLES));
    assemblyId = await createAssemblyWithConvocation();
  });

  beforeEach(() => {
    llm.respondWith(conceptFixture());
  });

  afterAll(async () => {
    await app.close();
  });

  it('no analiza un proceso sin descargos presentados', async () => {
    const process = await createProcess(
      SanctionProcessType.AssemblyParticipation,
    );

    const { body } = await startAnalysis(process.id).expect(409);
    expect(body.message).toContain('aún no ha presentado descargos');
  });

  it('no analiza tipos de proceso que aún no admiten descargos', async () => {
    const process = await createProcess(SanctionProcessType.Coexistence);

    const { body } = await startAnalysis(process.id).expect(409);
    expect(body.message).toContain('aún no tiene descargos');
  });

  it('analiza con el contexto de la asamblea del proceso y registra la decisión', async () => {
    const process = await createProcess(
      SanctionProcessType.AssemblyParticipation,
    );
    fileCase(process);

    const analysis = await analyze(process.id);

    expect(analysis).toMatchObject({
      status: 'COMPLETED',
      outcome: 'NOT_RECOMMEND_SANCTION',
      originalComment: conceptFixture().comment,
      currentComment: conceptFixture().comment,
    });
    expect(analysis.sources).toEqual([
      expect.objectContaining({
        label: 'D1',
        role: 'ASSEMBLY',
        name: 'Convocatoria asamblea (ASM-2026-001)',
      }),
      expect.objectContaining({ label: 'P1', role: 'EVIDENCE' }),
    ]);
    expect(analysis.citations?.[0]).toMatchObject({
      documentLabel: 'D1',
      documentName: 'Convocatoria asamblea (ASM-2026-001)',
    });
    const sent = llm.requests.at(-1)!;
    expect(sent.content.filter(({ type }) => type === 'pdf')).toHaveLength(2);

    const edited =
      'Concepto: NO procede recomendar la sanción. Texto ajustado.';
    const { body: revised } = await http()
      .post(`${base(process.id)}/defense-analyses/${analysis.id}/revisions`)
      .set(bearer(tokens.pinos))
      .send({ comment: edited })
      .expect(201);
    expect(revised).toMatchObject({
      originalComment: conceptFixture().comment,
      currentComment: edited,
      revisions: [expect.objectContaining({ comment: edited })],
    });

    const { body: decision } = await http()
      .post(`${base(process.id)}/defense-decision`)
      .set(bearer(tokens.pinos))
      .send({ analysisId: analysis.id, decision: 'NOT_IMPOSE' })
      .expect(201);
    expect(decision).toMatchObject({
      decision: 'NOT_IMPOSE',
      finalComment: edited,
    });

    await http()
      .post(`${base(process.id)}/defense-decision`)
      .set(bearer(tokens.pinos))
      .send({ analysisId: analysis.id, decision: 'IMPOSE' })
      .expect(409);
    await http()
      .post(`${base(process.id)}/defense-analyses/${analysis.id}/revisions`)
      .set(bearer(tokens.pinos))
      .send({ comment: 'Otro texto' })
      .expect(409);
    await startAnalysis(process.id).expect(409);
  });

  it('un fallo del proveedor queda registrado y permite reintentar', async () => {
    const process = await createProcess(
      SanctionProcessType.AssemblyParticipation,
    );
    fileCase(process);
    llm.failWith(new LlmRequestError('anthropic', '529 Overloaded'));

    const failed = await analyze(process.id);
    expect(failed.status).toBe('FAILED');
    expect(failed.failureReason).toContain('529 Overloaded');

    await http()
      .post(`${base(process.id)}/defense-decision`)
      .set(bearer(tokens.pinos))
      .send({ analysisId: failed.id, decision: 'IMPOSE' })
      .expect(409);

    llm.respondWith(conceptFixture());
    expect((await analyze(process.id)).status).toBe('COMPLETED');

    const { body: history } = await http()
      .get(`${base(process.id)}/defense-analyses`)
      .set(bearer(tokens.pinos))
      .expect(200);
    expect(
      (history as { status: string }[]).map(({ status }) => status),
    ).toEqual(['COMPLETED', 'FAILED']);
  });

  it('una respuesta que no cumple el esquema deja el análisis fallido', async () => {
    const process = await createProcess(
      SanctionProcessType.AssemblyParticipation,
    );
    fileCase(process);
    llm.respondWith({ outcome: 'SI' });

    const analysis = await analyze(process.id);
    expect(analysis.status).toBe('FAILED');
    expect(analysis.failureReason).toContain('no es válida');
  });

  it('otro conjunto no ve ni analiza el proceso', async () => {
    const process = await createProcess(
      SanctionProcessType.AssemblyParticipation,
    );
    fileCase(process);

    await startAnalysis(process.id, tokens.robles).expect(404);
    await http()
      .get(`${base(process.id)}/defense-analyses`)
      .set(bearer(tokens.robles))
      .expect(404);
  });

  it('la base de datos impide alterar un análisis terminado', async () => {
    const process = await createProcess(
      SanctionProcessType.AssemblyParticipation,
    );
    fileCase(process);
    const analysis = await analyze(process.id);

    await expect(
      dataSource.query(
        `UPDATE defense_analyses SET original_comment = 'otro' WHERE id = $1`,
        [analysis.id],
      ),
    ).rejects.toThrow('terminado no se modifica');
  });
});
