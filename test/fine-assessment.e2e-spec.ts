import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { FineAssessmentService } from '../src/modules/fine-assessment/assessment/fine-assessment.service';
import { FineClassificationService } from '../src/modules/fine-assessment/classification/fine-classification.service';
import type { ConfirmFineClassificationDto } from '../src/modules/fine-assessment/dto/fine-assessment.dto';
import {
  type FineCaseFile,
  FineCaseSource,
} from '../src/modules/fine-assessment/case/fine-case-file';
import { IpaFineCaseSource } from '../src/modules/ipa-flow/sources/ipa-fine-case.source';
import { PscFineCaseSource } from '../src/modules/psc-flow/sources/psc-fine-case.source';
import { ipaRule } from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import { missingMinimumWage } from '../src/modules/fine-assessment/rules/fine-calculator';
import {
  FineBase,
  FineRuleOrigin,
  FineUnit,
} from '../src/modules/fine-assessment/rules/fine-rule';
import { SanctionProcessType } from '../src/modules/sanction-processes/entities/sanction-process.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import { colombiaYearOf } from '../src/utils/colombia-date';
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

interface RunBody {
  id: string;
  status: string;
  failureReason: string | null;
}

interface ProposalBody extends RunBody {
  proposal: {
    rules: {
      key: string;
      verified: boolean;
      citations: { documentLabel: string; documentId: string }[];
    }[];
    notices: string[];
    adjustments: string[];
  } | null;
  sources: { label: string; role: string; documentId: string }[];
  requestedByName: string | null;
}

interface ClassificationBody extends RunBody {
  result: { outcome: string; conductKey: string | null } | null;
}

const cite = (documentLabel: string, article = '12') => ({
  documentLabel,
  article,
  numeral: null,
  page: null,
  excerpt: 'La multa se tasa según esta disposición.',
});

const emptyRecidivism = { windowMonths: null, subject: null, scope: null };
const money = (fromOccurrence: number, value: number, unit: string) => ({
  fromOccurrence,
  value,
  unit,
  measureDescription: null,
  measureExecution: null,
});
const noConciliation = {
  requirement: null,
  onlyWithAffectedParty: false,
  upToOccurrence: null,
  citations: [],
};
const conciliationNotRequired = {
  ...noConciliation,
  requirement: 'NOT_REQUIRED',
};
const noCap = { value: null, unit: null };
const noRounding = { mode: null, multiple: null };

/** Respuesta del agente para la tabla del conjunto (D1 = manual del conjunto). */
const tenantProposalOutput = () => ({
  summary: 'Se encontraron la regla IPA y una conducta de convivencia.',
  rules: [
    {
      key: 'ipa',
      processType: 'IPA',
      conductName: null,
      conductDescription: null,
      sanctionKind: 'PECUNIARY',
      base: 'MONTHLY_FEE',
      steps: [money(1, 1, 'INSTALLMENTS'), money(2, 2, 'INSTALLMENTS')],
      recidivism: {
        windowMonths: 24,
        subject: 'UNIT',
        scope: 'SAME_PROCESS_TYPE',
      },
      modifiers: [],
      cap: noCap,
      rounding: noRounding,
      citations: [cite('D1', '8')],
      conciliation: noConciliation,
    },
    {
      key: 'ruido',
      processType: 'PSC',
      conductName: 'Ruido excesivo',
      conductDescription: 'Ruido que perturba la tranquilidad.',
      sanctionKind: 'PECUNIARY',
      base: 'MONTHLY_FEE',
      steps: [money(1, 50, 'PERCENT')],
      recidivism: emptyRecidivism,
      modifiers: [
        {
          key: 'nocturno',
          label: 'En horario nocturno',
          kind: 'AGGRAVATING',
          percent: 25,
          citations: [cite('D1', '13')],
        },
      ],
      cap: noCap,
      rounding: noRounding,
      citations: [cite('D1', '12')],
      conciliation: conciliationNotRequired,
    },
    {
      key: 'parqueo',
      processType: 'PSC',
      conductName: 'Parqueo indebido',
      conductDescription: 'Parquear en zona prohibida.',
      sanctionKind: 'PECUNIARY',
      base: 'MONTHLY_FEE',
      steps: [money(1, 30, 'PERCENT')],
      recidivism: emptyRecidivism,
      modifiers: [],
      cap: noCap,
      rounding: noRounding,
      citations: [cite('D9')],
      conciliation: conciliationNotRequired,
    },
  ],
  gaps: [],
  ambiguities: [],
  conflicts: [],
});

const NOT_REQUIRED_CONCILIATION = {
  requirement: 'NOT_REQUIRED',
  conditions: { onlyWithAffectedParty: false, upToOccurrence: null },
  citations: [],
};

/** Reglas a confirmar a partir de la propuesta (forma del DTO). */
const confirmedRules = (manualId: string) => [
  {
    key: 'ipa',
    processType: 'IPA',
    conduct: null,
    sanctionKind: 'PECUNIARY',
    base: 'MONTHLY_FEE',
    steps: [
      { fromOccurrence: 1, value: 1, unit: 'INSTALLMENTS' },
      { fromOccurrence: 2, value: 2, unit: 'INSTALLMENTS' },
    ],
    recidivism: {
      windowMonths: 24,
      subject: 'UNIT',
      scope: 'SAME_PROCESS_TYPE',
    },
    modifiers: [],
    citations: [{ ...cite('D1', '8'), documentId: manualId }],
    origin: 'AGENT',
  },
  {
    key: 'ruido',
    processType: 'PSC',
    conduct: {
      name: 'Ruido excesivo',
      description: 'Ruido que perturba la tranquilidad.',
    },
    sanctionKind: 'PECUNIARY',
    base: 'MONTHLY_FEE',
    steps: [{ fromOccurrence: 1, value: 50, unit: 'PERCENT' }],
    modifiers: [
      {
        key: 'nocturno',
        label: 'En horario nocturno',
        kind: 'AGGRAVATING',
        percent: 25,
        citations: [{ ...cite('D1', '13'), documentId: manualId }],
      },
    ],
    citations: [{ ...cite('D1', '12'), documentId: manualId }],
    conciliation: NOT_REQUIRED_CONCILIATION,
    origin: 'AGENT',
  },
  {
    key: 'basuras',
    processType: 'PSC',
    conduct: {
      name: 'Basuras fuera de horario',
      description: 'Sacar las basuras fuera del horario de recolección.',
    },
    sanctionKind: 'PECUNIARY',
    base: 'MONTHLY_FEE',
    steps: [
      {
        fromOccurrence: 1,
        measure: {
          description: 'amonestación escrita',
          execution: 'IMMEDIATE',
        },
      },
      { fromOccurrence: 2, value: 100, unit: 'PERCENT' },
    ],
    recidivism: {
      windowMonths: 12,
      subject: 'RESPONDENT',
      scope: 'SAME_CONDUCT',
    },
    modifiers: [],
    citations: [],
    basis: 'Decisión de la administración',
    conciliation: NOT_REQUIRED_CONCILIATION,
    origin: 'ADMINISTRATOR',
  },
];

/** Expedientes en memoria (lo que harán los flujos IPA y PSC). */
class InMemoryFineCases extends FineCaseSource {
  readonly files = new Map<string, FineCaseFile>();

  constructor(readonly processType: SanctionProcessType) {
    super();
  }

  load(tenantId: string, processId: string) {
    return Promise.resolve(this.files.get(`${tenantId}:${processId}`) ?? null);
  }
}

describe('Agente tasador de multas (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let llm: FakeLlmProvider;
  let assessments: FineAssessmentService;
  let classifications: FineClassificationService;
  const ipaCases = new InMemoryFineCases(
    SanctionProcessType.AssemblyParticipation,
  );
  const pscCases = new InMemoryFineCases(SanctionProcessType.Coexistence);
  let rootToken: string;
  const tenants = { pinos: '', robles: '' };
  const tokens = { pinos: '', robles: '' };
  const assemblies = { main: '', other: '' };
  let unitId: string;
  let manualId: string;
  let tenantProposalId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const processBase = (processId: string) =>
    `${API}/tenant/sanction-processes/${processId}`;

  /** La confirmación la hace el flujo PSC (cambia el estado); aquí se prueba el núcleo. */
  const confirmClassification = async (
    processId: string,
    dto: ConfirmFineClassificationDto,
  ) => {
    const [{ id }] = await dataSource.query<{ id: string }[]>(
      `SELECT id FROM users WHERE email = $1`,
      [PINOS.administratorEmail],
    );
    return dataSource.transaction((manager) =>
      classifications.confirm(manager, tenants.pinos, processId, dto, {
        actorUserId: id,
        meta: { ipAddress: null, userAgent: null },
      }),
    );
  };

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

  const uploadTenantDocument = async (name: string) => {
    const { body } = await http()
      .post(`${API}/tenant/documents`)
      .set(bearer(tokens.pinos))
      .field('name', name)
      .attach('file', Buffer.from(`%PDF-1.7 ${name}`), {
        filename: `${name}.pdf`,
        contentType: 'application/pdf',
      })
      .expect(201);
    return body as { id: string };
  };

  const createAssemblyWithConvocation = async (heldOn: string) => {
    const { body: assembly } = await http()
      .post(`${API}/tenant/assemblies`)
      .set(bearer(tokens.pinos))
      .send({ type: 'ORDINARY', heldOn })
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

  const createProcess = async (type: SanctionProcessType) => {
    const { body } = await http()
      .post(`${API}/tenant/sanction-processes`)
      .set(bearer(tokens.pinos))
      .send({ type, propertyId: unitId })
      .expect(201);
    return body as { id: string; code: string };
  };

  const fileCase = (
    process: { id: string; code: string },
    type: SanctionProcessType,
    overrides: Partial<FineCaseFile> = {},
  ) => {
    const source =
      type === SanctionProcessType.Coexistence ? pscCases : ipaCases;
    source.files.set(`${tenants.pinos}:${process.id}`, {
      processId: process.id,
      processCode: process.code,
      type,
      occurredOn: '2027-01-20',
      assemblyId: null,
      propertyId: unitId,
      ownerIds: ['propietario-1'],
      respondentIds: ['propietario-1'],
      unitLocation: 'Torre 3 - Apartamento 101',
      monthlyFee: 350_000,
      fallbackRule: null,
      precedents: [],
      successiveAmounts: [],
      allegation: null,
      statement: null,
      evidence: [],
      hasAffectedParty: false,
      breachedAgreementOf: null,
      ...overrides,
    });
  };

  const waitFinished = async <T extends RunBody>(path: string): Promise<T> => {
    const deadline = Date.now() + 3_000;
    for (;;) {
      const { body } = await http()
        .get(path)
        .set(bearer(tokens.pinos))
        .expect(200);
      if ((body as T).status !== 'RUNNING') return body as T;
      if (Date.now() > deadline) throw new Error('El agente no terminó');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  const propose = async (assemblyId?: string) => {
    const { body } = await http()
      .post(`${API}/tenant/fine-schedules/proposals`)
      .set(bearer(tokens.pinos))
      .send(assemblyId ? { assemblyId } : {})
      .expect(202);
    return waitFinished<ProposalBody>(
      `${API}/tenant/fine-schedules/proposals/${(body as RunBody).id}`,
    );
  };

  const confirmSchedule = (body: object, token = tokens.pinos) =>
    http().post(`${API}/tenant/fine-schedules`).set(bearer(token)).send(body);

  const preview = async (processId: string) =>
    (
      await http()
        .get(`${processBase(processId)}/fine-assessment/preview`)
        .set(bearer(tokens.pinos))
        .expect(200)
    ).body as {
      calculation: {
        kind: string;
        breakdown?: {
          amount: number;
          occurrence: number;
          equivalence: string;
          basis: string;
        };
        missing?: string[];
      };
      ruleSource: string | null;
    };

  beforeAll(async () => {
    ({ app, dataSource, email, storage, llm } = await createTestApp());
    // IPA y PSC ya tienen su fuente real (sus flujos): se reemplaza su lectura por la memoria.
    jest
      .spyOn(app.get(IpaFineCaseSource), 'load')
      .mockImplementation((tenantId, processId) =>
        ipaCases.load(tenantId, processId),
      );
    jest
      .spyOn(app.get(PscFineCaseSource), 'load')
      .mockImplementation((tenantId, processId) =>
        pscCases.load(tenantId, processId),
      );
    assessments = app.get(FineAssessmentService);
    classifications = app.get(FineClassificationService);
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
    unitId = await firstUnit(tokens.pinos);
    manualId = (await uploadTenantDocument('Manual de convivencia')).id;
    assemblies.main = await createAssemblyWithConvocation('2027-01-20');
    assemblies.other = await createAssemblyWithConvocation('2026-03-15');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('tabla de tasación', () => {
    it('el agente propone, el administrador confirma versiones y la tabla queda vigente', async () => {
      llm.respondWith(tenantProposalOutput());
      const proposal = await propose();
      tenantProposalId = proposal.id;

      expect(proposal.status).toBe('COMPLETED');
      expect(proposal.sources).toEqual([
        expect.objectContaining({
          label: 'D1',
          role: 'TENANT',
          documentId: manualId,
        }),
      ]);
      expect(
        proposal.proposal!.rules.map(({ key, verified }) => [key, verified]),
      ).toEqual([
        ['ipa', true],
        ['ruido', true],
        ['parqueo', false],
      ]);
      expect(proposal.proposal!.notices).toEqual(
        expect.arrayContaining([expect.stringContaining('«D9»')]),
      );

      const { body: v1 } = await confirmSchedule({
        proposalId: proposal.id,
        rules: confirmedRules(manualId),
      }).expect(201);
      expect(v1).toMatchObject({
        version: 1,
        assemblyId: null,
        warnings: [],
        confirmedByName: expect.any(String),
      });
      expect(proposal.requestedByName).toBe(v1.confirmedByName);
      expect(v1.rules[0].citations[0]).toMatchObject({
        documentName: 'Manual de convivencia',
        documentId: manualId,
      });
      expect(v1.rules[2]).toMatchObject({
        key: 'basuras',
        steps: [
          {
            fromOccurrence: 1,
            measure: {
              description: 'amonestación escrita',
              execution: 'IMMEDIATE',
            },
          },
          { fromOccurrence: 2, value: 100, unit: 'PERCENT' },
        ],
        conciliation: { requirement: 'NOT_REQUIRED' },
      });

      const { body: v2 } = await confirmSchedule({
        proposalId: proposal.id,
        rules: confirmedRules(manualId),
      }).expect(201);
      expect(v2.version).toBe(2);

      const { body: current } = await http()
        .get(`${API}/tenant/fine-schedules/current`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(current).toMatchObject({ version: 2, outdated: false });

      const { body: versions } = await http()
        .get(`${API}/tenant/fine-schedules/versions`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(
        (versions as { version: number }[]).map(({ version }) => version),
      ).toEqual([2, 1]);

      await expect(
        dataSource.query(
          `UPDATE fine_schedules SET version = 9 WHERE id = $1`,
          [v1.id],
        ),
      ).rejects.toThrow('no se modifican');
    });

    it('rechaza reglas del agente sin cita válida y citas a documentos no entregados', async () => {
      llm.respondWith(tenantProposalOutput());
      const proposal = await propose();
      const [ipa] = confirmedRules(manualId);

      const { body: uncited } = await confirmSchedule({
        proposalId: proposal.id,
        rules: [{ ...ipa, citations: [] }],
      }).expect(400);
      expect(uncited.message).toEqual([
        expect.stringContaining('Asúmela como regla del administrador'),
      ]);

      const { body: forged } = await confirmSchedule({
        proposalId: proposal.id,
        rules: [
          { ...ipa, citations: [{ ...cite('D9'), documentId: manualId }] },
        ],
      }).expect(400);
      expect(forged.message).toEqual(
        expect.arrayContaining([expect.stringContaining('«D9»')]),
      );

      await confirmSchedule({
        rules: [
          { ...ipa, citations: [], origin: FineRuleOrigin.Administrator },
        ],
      }).expect(201);
    });

    it('una conducta que exige conciliación no se confirma sin la etapa habilitada y apartarse de la propuesta exige justificación', async () => {
      const [, noise] = confirmedRules(manualId);
      const { body } = await confirmSchedule({
        proposalId: tenantProposalId,
        rules: [
          {
            ...noise,
            conciliation: {
              requirement: 'REQUIRED',
              conditions: { onlyWithAffectedParty: true, upToOccurrence: 1 },
              citations: [{ ...cite('D1', '20'), documentId: manualId }],
            },
          },
        ],
      }).expect(400);
      expect(body.message).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            'no tiene habilitada la etapa de conciliación',
          ),
          expect.stringContaining(
            'se aparta de la propuesta del agente en «ruido»',
          ),
        ]),
      );
    });

    it('la regla de una asamblea solo vale para esa asamblea', async () => {
      llm.respondWith({
        ...tenantProposalOutput(),
        rules: [
          {
            ...tenantProposalOutput().rules[0],
            steps: [{ fromOccurrence: 1, value: 1.5, unit: 'INSTALLMENTS' }],
            recidivism: emptyRecidivism,
            citations: [cite('D2', '3')],
          },
          { ...tenantProposalOutput().rules[1], citations: [cite('D2')] },
        ],
      });
      const proposal = await propose(assemblies.main);
      expect(proposal.sources.map(({ role }) => role)).toEqual([
        'TENANT',
        'ASSEMBLY',
      ]);
      expect(proposal.proposal!.rules.map(({ key }) => key)).toEqual(['ipa']);
      const assemblyDoc = proposal.sources[1].documentId;

      await confirmSchedule({
        assemblyId: assemblies.main,
        proposalId: proposal.id,
        rules: [
          {
            ...confirmedRules(manualId)[0],
            steps: [{ fromOccurrence: 1, value: 1.5, unit: 'INSTALLMENTS' }],
            recidivism: null,
            citations: [{ ...cite('D2', '3'), documentId: assemblyDoc }],
          },
        ],
      }).expect(201);

      await confirmSchedule({
        assemblyId: assemblies.other,
        proposalId: proposal.id,
        rules: [],
      }).expect(400);
      const { body: other } = await http()
        .get(
          `${API}/tenant/fine-schedules/current?assemblyId=${assemblies.other}`,
        )
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(other).toEqual({});
    });

    it('expone las asambleas con su versión vigente y el estado de la etapa de conciliación', async () => {
      const { body } = await http()
        .get(`${API}/tenant/fine-schedules/context`)
        .set(bearer(tokens.pinos))
        .expect(200);
      const context = body as {
        assemblies: {
          id: string;
          code: string;
          currentVersion: number | null;
        }[];
        conciliationStageEnabled: boolean;
      };
      expect(context.conciliationStageEnabled).toBe(false);
      expect(context.assemblies).toEqual([
        expect.objectContaining({
          id: assemblies.main,
          code: expect.stringMatching(/^ASM-2027-/),
          currentVersion: 1,
        }),
        expect.objectContaining({ id: assemblies.other, currentVersion: null }),
      ]);

      const { body: robles } = await http()
        .get(`${API}/tenant/fine-schedules/context`)
        .set(bearer(tokens.robles))
        .expect(200);
      expect((robles as typeof context).assemblies).toEqual([]);
    });
  });

  describe('tasación de un proceso', () => {
    it('tasa la inasistencia con la regla de su asamblea sin llamar al modelo', async () => {
      const process = await createProcess(
        SanctionProcessType.AssemblyParticipation,
      );
      fileCase(process, SanctionProcessType.AssemblyParticipation, {
        assemblyId: assemblies.main,
      });
      const calls = llm.requests.length;

      const result = await preview(process.id);

      expect(result.ruleSource).toBe('ASSEMBLY_SCHEDULE');
      expect(result.calculation.breakdown).toMatchObject({
        amount: 525_000,
        equivalence: '1,5 cuotas de la expensa común',
      });
      expect(result.calculation.breakdown!.basis).toContain('Convocatoria');
      expect(llm.requests).toHaveLength(calls);
    });

    it('cuenta la reincidencia y fija un valor inmutable', async () => {
      const process = await createProcess(
        SanctionProcessType.AssemblyParticipation,
      );
      fileCase(process, SanctionProcessType.AssemblyParticipation, {
        assemblyId: assemblies.other,
        precedents: [
          {
            processId: 'anterior',
            code: 'LP-IPA-3101-2026-1',
            type: SanctionProcessType.AssemblyParticipation,
            conductKey: null,
            occurredOn: '2026-03-15',
            propertyId: unitId,
            ownerIds: ['propietario-1'],
            respondentIds: ['propietario-1'],
          },
        ],
      });

      const fixed = await assessments.fix(tenants.pinos, process.id, null);
      expect(fixed).toMatchObject({
        amount: 700_000,
        equivalence:
          'dos (2) cuotas de la expensa común por reincidencia (2.ª ocurrencia)',
        basis: 'regla de tasación definida por la administración del conjunto',
        assessedById: null,
      });
      await expect(
        assessments.fix(tenants.pinos, process.id, null),
      ).rejects.toThrow('ya fue tasada');

      await confirmSchedule({
        rules: [
          {
            ...confirmedRules(manualId)[0],
            citations: [],
            origin: FineRuleOrigin.Administrator,
            steps: [{ fromOccurrence: 1, value: 1, unit: 'INSTALLMENTS' }],
            recidivism: null,
          },
        ],
      }).expect(201);
      const { body: stored } = await http()
        .get(`${processBase(process.id)}/fine-assessment`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(stored.amount).toBe(700_000);

      await expect(
        dataSource.query(
          `UPDATE fine_assessments SET amount = 1 WHERE id = $1`,
          [fixed.id],
        ),
      ).rejects.toThrow('no se modifican');
    });

    it('sin cuota de la unidad no se tasa', async () => {
      const process = await createProcess(
        SanctionProcessType.AssemblyParticipation,
      );
      fileCase(process, SanctionProcessType.AssemblyParticipation, {
        monthlyFee: null,
      });

      const result = await preview(process.id);
      expect(result.calculation.kind).toBe('BLOCKED');
      await expect(
        assessments.fix(tenants.pinos, process.id, null),
      ).rejects.toThrow('cuota de expensa común');
    });

    it('otro conjunto no ve la tasación ni la tabla', async () => {
      const process = await createProcess(
        SanctionProcessType.AssemblyParticipation,
      );
      await http()
        .get(`${processBase(process.id)}/fine-assessment`)
        .set(bearer(tokens.robles))
        .expect(404);
      const { body } = await http()
        .get(`${API}/tenant/fine-schedules/current`)
        .set(bearer(tokens.robles))
        .expect(200);
      expect(body).toEqual({});
    });
  });

  describe('clasificación de convivencia', () => {
    it('un hecho sin conducta del catálogo queda sin clasificar y el Consejo lo clasifica con justificación', async () => {
      await confirmSchedule({
        proposalId: tenantProposalId,
        rules: confirmedRules(manualId),
      }).expect(201);
      const process = await createProcess(SanctionProcessType.Coexistence);
      fileCase(process, SanctionProcessType.Coexistence, {
        allegation: 'Música a alto volumen a la 1 a. m.',
        evidence: [
          {
            id: 'video',
            name: 'Video del vigilante',
            fileName: 'video.pdf',
            contentType: 'application/pdf',
            sizeBytes: 12,
            read: () => Promise.resolve(Buffer.from('%PDF-1.4 vid')),
          },
        ],
      });
      llm.respondWith({
        outcome: 'INCONCLUSIVE',
        conductKey: null,
        explanation:
          'El hecho no corresponde claramente a una conducta del catálogo.',
        modifiers: [],
        alternatives: [],
        citations: [],
        issues: [{ kind: 'NO_MATCHING_CONDUCT', description: 'No encaja.' }],
      });

      const { body: started } = await http()
        .post(`${processBase(process.id)}/fine-classifications`)
        .set(bearer(tokens.pinos))
        .expect(202);
      const classification = await waitFinished<ClassificationBody>(
        `${processBase(process.id)}/fine-classifications/${(started as RunBody).id}`,
      );
      expect(classification.result).toMatchObject({
        outcome: 'INCONCLUSIVE',
        conductKey: null,
      });

      const confirmation = {
        classificationId: classification.id,
        conductKey: 'ruido',
        modifierKeys: ['nocturno'],
      };
      await expect(
        confirmClassification(process.id, confirmation),
      ).rejects.toThrow('justificación');
      const confirmed = await confirmClassification(process.id, {
        ...confirmation,
        justification: 'El video muestra música a alto volumen.',
      });
      expect(confirmed.conciliation).toMatchObject({ required: false });
      await expect(
        confirmClassification(process.id, {
          ...confirmation,
          justification: 'Otra vez.',
        }),
      ).rejects.toThrow('ya confirmó');
      await http()
        .post(`${processBase(process.id)}/fine-classifications`)
        .set(bearer(tokens.pinos))
        .expect(409);

      const result = await preview(process.id);
      expect(result.calculation.breakdown).toMatchObject({ amount: 218_750 });
    });

    it('una clasificación definitiva sugiere el monto, pendiente de confirmación del Consejo', async () => {
      const process = await createProcess(SanctionProcessType.Coexistence);
      fileCase(process, SanctionProcessType.Coexistence, {
        allegation: 'Fiesta con música a alto volumen hasta las 3 a. m.',
        evidence: [
          {
            id: 'acta-vigilancia',
            name: 'Minuta de vigilancia',
            fileName: 'minuta.pdf',
            contentType: 'application/pdf',
            sizeBytes: 15,
            read: () => Promise.resolve(Buffer.from('%PDF-1.4 minuta')),
          },
        ],
      });
      llm.respondWith({
        outcome: 'CLASSIFIED',
        conductKey: 'ruido',
        explanation: 'La minuta registra música a alto volumen a las 3 a. m.',
        modifiers: [
          {
            key: 'nocturno',
            evidenceLabels: ['P1'],
            explanation: 'Hora registrada en la minuta.',
          },
        ],
        alternatives: [],
        citations: [cite('D1', '12')],
        issues: [],
      });

      const { body: started } = await http()
        .post(`${processBase(process.id)}/fine-classifications`)
        .set(bearer(tokens.pinos))
        .expect(202);
      const classification = await waitFinished<
        ClassificationBody & {
          result: {
            suggestions: {
              kind: string;
              conductKey: string;
              modifierKeys: string[];
              calculation: { kind: string; breakdown: { amount: number } };
            }[];
          };
        }
      >(
        `${processBase(process.id)}/fine-classifications/${(started as RunBody).id}`,
      );

      expect(classification.result).toMatchObject({
        outcome: 'CLASSIFIED',
        suggestions: [
          {
            kind: 'PROPOSED',
            conductKey: 'ruido',
            modifierKeys: ['nocturno'],
            calculation: { kind: 'ASSESSED', breakdown: { amount: 218_750 } },
          },
        ],
      });
      const { body: confirmation } = await http()
        .get(`${processBase(process.id)}/fine-classification/confirmation`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(confirmation).toEqual({});
      const result = await preview(process.id);
      expect(result.calculation.kind).toBe('BLOCKED');
    });

    it('la clasificación solo aplica a procesos de convivencia', async () => {
      const process = await createProcess(
        SanctionProcessType.AssemblyParticipation,
      );
      fileCase(process, SanctionProcessType.AssemblyParticipation);
      await http()
        .post(`${processBase(process.id)}/fine-classifications`)
        .set(bearer(tokens.pinos))
        .expect(409);
    });
  });

  it('una tabla queda desactualizada cuando cambia un documento del conjunto', async () => {
    await uploadTenantDocument('Reglamento de propiedad horizontal');
    const { body } = await http()
      .get(`${API}/tenant/fine-schedules/current`)
      .set(bearer(tokens.pinos))
      .expect(200);
    expect(body.outdated).toBe(true);
  });

  it('sin tabla confirmada se tasa con la regla de respaldo del flujo', async () => {
    const roblesUnit = await firstUnit(tokens.robles);
    const { body } = await http()
      .post(`${API}/tenant/sanction-processes`)
      .set(bearer(tokens.robles))
      .send({
        type: SanctionProcessType.AssemblyParticipation,
        propertyId: roblesUnit,
      })
      .expect(201);
    const process = body as { id: string; code: string };
    ipaCases.files.set(`${tenants.robles}:${process.id}`, {
      processId: process.id,
      processCode: process.code,
      type: SanctionProcessType.AssemblyParticipation,
      occurredOn: '2027-01-20',
      assemblyId: null,
      propertyId: roblesUnit,
      ownerIds: ['propietario-robles'],
      respondentIds: ['propietario-robles'],
      unitLocation: 'Torre 3 - Apartamento 101',
      monthlyFee: 350_000,
      fallbackRule: ipaRule({
        citations: [],
        recidivism: null,
        steps: [{ fromOccurrence: 1, value: 1, unit: FineUnit.Installments }],
        origin: FineRuleOrigin.Administrator,
        basis: 'Reglamento de PH, art. 45, num. 2',
      }),
      precedents: [],
      successiveAmounts: [],
      allegation: null,
      statement: null,
      evidence: [],
      hasAffectedParty: false,
      breachedAgreementOf: null,
    });

    const { body: result } = await http()
      .get(`${processBase(process.id)}/fine-assessment/preview`)
      .set(bearer(tokens.robles))
      .expect(200);
    expect(result.ruleSource).toBe('FALLBACK');
    expect(result.calculation.breakdown).toMatchObject({
      amount: 350_000,
      basis: 'Reglamento de PH, art. 45, num. 2',
    });
  });

  it('con base SMMLV usa el valor del año de la imposición que registra el SUPERADMIN', async () => {
    const roblesUnit = await firstUnit(tokens.robles);
    const { body } = await http()
      .post(`${API}/tenant/sanction-processes`)
      .set(bearer(tokens.robles))
      .send({
        type: SanctionProcessType.AssemblyParticipation,
        propertyId: roblesUnit,
      })
      .expect(201);
    const process = body as { id: string; code: string };
    ipaCases.files.set(`${tenants.robles}:${process.id}`, {
      processId: process.id,
      processCode: process.code,
      type: SanctionProcessType.AssemblyParticipation,
      // El hecho es de un año anterior: manda el año en que se impone.
      occurredOn: '2020-01-20',
      assemblyId: null,
      propertyId: roblesUnit,
      ownerIds: ['propietario-robles'],
      respondentIds: ['propietario-robles'],
      unitLocation: 'Torre 3 - Apartamento 101',
      monthlyFee: 350_000,
      fallbackRule: ipaRule({
        citations: [],
        recidivism: null,
        base: FineBase.MinimumWage,
        steps: [{ fromOccurrence: 1, value: 0.1, unit: FineUnit.MinimumWages }],
        origin: FineRuleOrigin.Administrator,
        basis: 'Reglamento de PH, art. 45, num. 2',
      }),
      precedents: [],
      successiveAmounts: [],
      allegation: null,
      statement: null,
      evidence: [],
      hasAffectedParty: false,
      breachedAgreementOf: null,
    });
    const preview = () =>
      http()
        .get(`${processBase(process.id)}/fine-assessment/preview`)
        .set(bearer(tokens.robles))
        .expect(200);
    const year = colombiaYearOf();

    const blocked = (await preview()).body;
    expect(blocked.calculation).toEqual({
      kind: 'BLOCKED',
      missing: [missingMinimumWage(year)],
    });

    await http()
      .put(`${API}/admin/context/minimum-wages/2020`)
      .set(bearer(rootToken))
      .send({ amount: 877_803 })
      .expect(200);
    await http()
      .put(`${API}/admin/context/minimum-wages/${year}`)
      .set(bearer(rootToken))
      .send({ amount: 2_000_000 })
      .expect(200);

    const { body: result } = await preview();
    expect(result.calculation.breakdown).toMatchObject({
      base: FineBase.MinimumWage,
      minimumWage: { year, amount: 2_000_000 },
      amount: 200_000,
      equivalence: '0,1 salarios mínimos mensuales legales vigentes (SMMLV)',
    });
  });
});
