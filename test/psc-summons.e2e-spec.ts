import { FineAssessment } from '../src/modules/fine-assessment/entities/fine-assessment.entity';
import {
  citationFixture,
  pscRule,
} from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import {
  ConciliationRequirement,
  FineUnit,
  NO_CONCILIATION_CONDITIONS,
} from '../src/modules/fine-assessment/rules/fine-rule';
import { SanctionCaseFile } from '../src/modules/sanction-cases/entities/sanction-case-file.entity';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../src/modules/sanction-cases/entities/sanction-document.entity';
import { SanctionCaseLinks } from '../src/modules/sanction-cases/links/sanction-case-links';
import { User } from '../src/modules/users/entities/user.entity';
import {
  API,
  bearer,
  COUNCIL_EMAIL,
  COUNCILLOR,
  createPscScenario,
  LESSEE,
  MONTHLY_FEE,
  OWNER,
  PINOS,
  processBase,
  PSC,
  type PscScenario,
} from './utils/psc-scenario';

/** Conducta con multa desde la primera ocurrencia (100 % de la cuota). */
const parkingRule = pscRule({
  key: 'parqueo',
  conduct: {
    name: 'Parqueo indebido',
    description: 'Vehículo en zona prohibida.',
  },
  steps: [{ fromOccurrence: 1, value: 100, unit: FineUnit.Percent }],
});

/** Conducta que exige la conciliación previa. */
const petsRule = pscRule({
  key: 'mascotas',
  conduct: { name: 'Mascotas sin correa', description: 'Mascotas sueltas.' },
  conciliation: {
    requirement: ConciliationRequirement.Required,
    conditions: NO_CONCILIATION_CONDITIONS,
    citations: [{ ...citationFixture, article: '20', numeral: null }],
  },
});

interface PreviewBody {
  ready: boolean;
  blockers: string[];
  conciliationRequired: boolean;
  respondents: {
    capacity: string;
    people: { name: string; hasEmail: boolean }[];
  };
  informed: { name: string }[];
  calculation: { kind: string; breakdown?: { amount: number } };
  defenseTermDays: number;
  summons: Record<string, string | null>;
}

interface CaseBody {
  process: { status: string };
  caseFile: { defenseDeadline: string | null };
  assessment: {
    sanctionKind: string;
    amount: number | null;
    measure: { description: string } | null;
  } | null;
}

describe('Flujo PSC: fijación del valor y citación a descargos (e2e)', () => {
  let scenario: PscScenario;
  let admin: string;
  let council: string;

  const http = () => scenario.http();
  const preview = async (processId: string, token = admin) =>
    (
      await http()
        .get(`${PSC}/${processId}/summons/preview`)
        .set(bearer(token))
        .expect(200)
    ).body as PreviewBody;
  const confirmSummons = (processId: string, token = council) =>
    http().post(`${PSC}/${processId}/summons`).set(bearer(token));
  const caseOf = async (processId: string) =>
    (
      await http()
        .get(`${processBase(processId)}/case`)
        .set(bearer(admin))
        .expect(200)
    ).body as CaseBody;
  const setMonthlyFee = (monthlyFee: number | null) =>
    http()
      .patch(`${API}/tenant/properties/${scenario.unitId}`)
      .set(bearer(admin))
      .send({ monthlyFee })
      .expect(200);

  /** La entrega del correo avanza el expediente por eventos, fuera de la petición. */
  const waitStatus = async (processId: string, status: string) => {
    const deadline = Date.now() + 5_000;
    for (;;) {
      const current = await caseOf(processId);
      if (current.process.status === status) return current;
      if (Date.now() > deadline) {
        throw new Error(
          `Se esperaba ${status} y está en ${current.process.status}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  /** Registra un hecho y lo deja CLASIFICADO con la conducta indicada. */
  const classified = async (conductKey: string) => {
    const processId = await scenario.register();
    await scenario.classifyManually(processId, conductKey);
    return processId;
  };

  const summonsOf = (processId: string) =>
    scenario.dataSource.getRepository(SanctionDocument).findOneBy({
      sanctionProcessId: processId,
      kind: SanctionDocumentKind.Summons,
    });

  beforeAll(async () => {
    scenario = await createPscScenario([pscRule(), parkingRule, petsRule]);
    ({ admin, council } = scenario);
  });

  afterAll(async () => {
    await scenario.app.close();
  });

  describe('multa en pesos, sin conciliación', () => {
    let processId: string;

    it('al quedar clasificado, el Consejo recibe el aviso para fijar el valor', async () => {
      const before = scenario.sentTo(COUNCIL_EMAIL).length;
      processId = await scenario.register();
      await scenario.uploadEvidence(processId);
      await scenario.classifyManually(processId, 'parqueo');
      const deadline = Date.now() + 2_000;
      while (
        !scenario
          .sentTo(COUNCIL_EMAIL)
          .slice(before)
          .some(({ subject }) => subject.includes('Fijar el valor de la multa'))
      ) {
        if (Date.now() > deadline) throw new Error('No llegó el aviso');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    });

    it('el administrador ve la vista previa, pero no fija el valor (CA-10.1)', async () => {
      const body = await preview(processId);
      expect(body).toMatchObject({
        ready: true,
        blockers: [],
        conciliationRequired: false,
        respondents: {
          capacity: 'LESSEE',
          people: [{ name: 'Pedro Silva', hasEmail: true }],
        },
        informed: [{ name: 'Ana Gómez' }],
        calculation: { kind: 'ASSESSED', breakdown: { amount: MONTHLY_FEE } },
        defenseTermDays: 8,
      });
      expect(body.summons).toMatchObject({
        conduct: 'Parqueo indebido',
        evidenceList:
          'P1. Minuta de vigilancia: Minuta del 18 de noviembre, folio 23 (PDF).',
      });
      expect(body.summons.sanctionDescription).toMatch(
        /^multa pecuniaria por valor de \$\s?300\.000/,
      );

      const { body: denied } = await confirmSummons(processId, admin).expect(
        403,
      );
      expect(denied.code).toBe('CAPABILITY_DENIED');
    });

    it('sin cuota, no se fija nada y la administración recibe el motivo', async () => {
      await setMonthlyFee(null);
      const sentBefore = scenario.email.sent.length;
      const { body } = (await confirmSummons(processId).expect(409)) as {
        body: { message: string[] };
      };
      expect(body.message[0]).toBe(
        'No se puede fijar el valor ni enviar la citación:',
      );
      expect(body.message.join(' ')).toContain('cuota de expensa común');

      await scenario.email.waitForSent(sentBefore + 1);
      expect(scenario.email.sent.slice(sentBefore)).toEqual([
        expect.objectContaining({
          to: [PINOS.administratorEmail],
          subject: expect.stringContaining(
            'No se pudo fijar el valor ni enviar la citación',
          ),
        }),
      ]);
      const { dataSource } = scenario;
      expect(
        await dataSource
          .getRepository(SanctionCaseFile)
          .existsBy({ sanctionProcessId: processId }),
      ).toBe(false);
      expect(
        await dataSource
          .getRepository(FineAssessment)
          .existsBy({ sanctionProcessId: processId }),
      ).toBe(false);
      expect((await preview(processId)).ready).toBe(false);
      await setMonthlyFee(MONTHLY_FEE);
    });

    it('un consejero fija el valor y se cita a los arrendatarios (camino hasta CITADO)', async () => {
      const sentBefore = scenario.email.sent.length;
      const { body } = await confirmSummons(processId).expect(201);
      expect(body).toEqual({ status: 'PENDING_NOTIFICATION' });

      const { dataSource } = scenario;
      const councillor = await dataSource
        .getRepository(User)
        .findOneByOrFail({ email: COUNCILLOR.email });
      expect(
        await dataSource
          .getRepository(FineAssessment)
          .findOneByOrFail({ sanctionProcessId: processId }),
      ).toMatchObject({
        sanctionKind: 'PECUNIARY',
        amount: MONTHLY_FEE,
        measure: null,
        conduct: 'Parqueo indebido',
        assessedById: councillor.id,
      });
      const caseFile = await dataSource
        .getRepository(SanctionCaseFile)
        .findOneByOrFail({ sanctionProcessId: processId });
      expect(caseFile).toMatchObject({
        respondentCapacity: 'LESSEE',
        respondents: [expect.objectContaining({ name: 'Pedro Silva' })],
        ownerNames: 'Ana Gómez',
        terms: expect.objectContaining({ defenseTermDays: 8 }),
      });

      const summons = (await summonsOf(processId))!;
      expect(summons.title).toBe(
        'Citación a descargos — proceso sancionatorio de convivencia',
      );
      expect(summons.variables).toMatchObject({
        conduct: 'Parqueo indebido',
        respondentNames: 'Pedro Silva',
        respondentCapacity: 'arrendatario',
        defenseTermDays: 'ocho (8) días hábiles',
      });
      expect(JSON.stringify(summons.variables)).not.toContain(
        'Jorge Vigilante',
      );

      // Citación al arrendatario, copia informativa a la propietaria y aviso
      // de apertura al Consejo y a la administración.
      await scenario.email.waitForSent(sentBefore + 4);
      const sent = scenario.email.sent.slice(sentBefore);
      const toLessee = sent.find(({ to }) => to.includes(LESSEE.email))!;
      expect(toLessee.subject).toContain(
        'NOTIFICACIÓN – Citación a descargos – Proceso sancionatorio de convivencia',
      );
      expect(toLessee.text).toContain('PRESENTAR DESCARGOS');
      expect(toLessee.attachments).toHaveLength(1);
      const toOwner = sent.find(({ to }) => to.includes(OWNER.email))!;
      expect(toOwner.subject).toContain(
        'COPIA INFORMATIVA – Citación a descargos',
      );
      expect(toOwner.text).not.toContain('PRESENTAR DESCARGOS');
      const opened = sent.filter(({ subject }) =>
        subject.includes('Citación a descargos enviada'),
      );
      expect(opened.flatMap(({ to }) => to).sort()).toEqual(
        [COUNCIL_EMAIL, PINOS.administratorEmail].sort(),
      );

      const cited = await waitStatus(processId, 'AWAITING_DEFENSE');
      expect(cited.caseFile.defenseDeadline).toEqual(expect.any(String));
      expect(cited.assessment).toMatchObject({
        sanctionKind: 'PECUNIARY',
        amount: MONTHLY_FEE,
      });
    });

    it('el valor fijado no cambia con la cuota ni se vuelve a citar (CA-04)', async () => {
      await setMonthlyFee(500_000);
      expect((await caseOf(processId)).assessment?.amount).toBe(MONTHLY_FEE);
      await confirmSummons(processId).expect(409);
      await setMonthlyFee(MONTHLY_FEE);
    });

    it('la consulta pública muestra las pruebas y no el auto de apertura', async () => {
      const token = scenario.app.get(SanctionCaseLinks).tokenFor(processId);
      const { body } = await http()
        .get(`${API}/public/sanction-cases/${token}`)
        .expect(200);
      expect(body.sanction).toMatchObject({
        kind: 'PECUNIARY',
        amount: MONTHLY_FEE,
      });
      expect(body.evidence).toEqual([
        expect.objectContaining({ label: 'P1', fileName: 'minuta.pdf' }),
      ]);
      expect(
        (body.documents as { kind: string }[]).map(({ kind }) => kind),
      ).toEqual([SanctionDocumentKind.Summons]);
    });

    it('otro conjunto no ve la vista previa (CA-09)', async () => {
      await http()
        .get(`${PSC}/${processId}/summons/preview`)
        .set(bearer(scenario.otherAdmin))
        .expect(404);
    });
  });

  it('una conducta que exige conciliación no se cita sin esa etapa (CA-11)', async () => {
    const processId = await classified('mascotas');
    const { body } = await http()
      .get(`${PSC}/${processId}`)
      .set(bearer(admin))
      .expect(200);
    expect(body.process.status).toBe('IN_CONCILIATION');
    await http()
      .get(`${PSC}/${processId}/summons/preview`)
      .set(bearer(council))
      .expect(409);
    await confirmSummons(processId).expect(409);
    expect(await summonsOf(processId)).toBeNull();
  });

  it('la amonestación se fija como medida no pecuniaria, sin valor (CA-07)', async () => {
    const processId = await classified('ruido');
    expect((await preview(processId)).summons.sanctionDescription).toBe(
      'amonestación escrita',
    );
    await confirmSummons(processId).expect(201);

    expect(
      await scenario.dataSource
        .getRepository(FineAssessment)
        .findOneByOrFail({ sanctionProcessId: processId }),
    ).toMatchObject({
      sanctionKind: 'NON_PECUNIARY',
      amount: null,
      equivalence: null,
      measure: expect.objectContaining({ description: 'amonestación escrita' }),
    });
    const summons = (await summonsOf(processId))!;
    expect(summons.variables.sanctionDescription).toBe('amonestación escrita');
    expect((await caseOf(processId)).assessment).toMatchObject({
      sanctionKind: 'NON_PECUNIARY',
      amount: null,
      measure: { description: 'amonestación escrita' },
    });
  });

  it('si la citación no llega al responsable, la administración recibe el aviso', async () => {
    const processId = await classified('parqueo');
    const sentBefore = scenario.email.sent.length;
    scenario.email.failNextTo(LESSEE.email);
    await confirmSummons(processId).expect(201);

    const deadline = Date.now() + 3_000;
    let failed: (typeof scenario.email.sent)[number] | undefined;
    while (!failed) {
      failed = scenario.email.sent
        .slice(sentBefore)
        .find(({ subject }) =>
          subject.includes('No se pudo notificar la citación'),
        );
      if (Date.now() > deadline) throw new Error('No llegó el aviso de fallo');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(failed.to).toEqual([PINOS.administratorEmail]);
    expect(failed.text).toContain('Pedro Silva');
    expect((await caseOf(processId)).process.status).toBe(
      'PENDING_NOTIFICATION',
    );
  });
});
