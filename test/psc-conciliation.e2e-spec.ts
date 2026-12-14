import {
  citationFixture,
  pscRule,
} from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import {
  ConciliationRequirement,
  NO_CONCILIATION_CONDITIONS,
} from '../src/modules/fine-assessment/rules/fine-rule';
import { PscConciliationSweeper } from '../src/modules/psc-flow/conciliation/psc-conciliation.sweeper';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../src/modules/sanction-cases/entities/sanction-document.entity';
import { addBusinessDays } from '../src/utils/business-days';
import { todayInColombia } from '../src/utils/colombia-date';
import {
  API,
  bearer,
  COMMITTEE_MEMBER,
  COUNCIL_EMAIL,
  INCIDENT,
  LESSEE,
  OWNER,
  PINOS,
  PSC,
  type PscScenario,
  createPscScenario,
} from './utils/psc-scenario';

/** Conducta que exige la conciliación previa ante el comité. */
const petsRule = pscRule({
  key: 'mascotas',
  conduct: { name: 'Mascotas sin correa', description: 'Mascotas sueltas.' },
  conciliation: {
    requirement: ConciliationRequirement.Required,
    conditions: NO_CONCILIATION_CONDITIONS,
    citations: [{ ...citationFixture, article: '20', numeral: null }],
  },
});

const AFFECTED = { name: 'Rosa Vecina', email: 'rosa@vecina.test' };
const STAGE = `${API}/tenant/sanction-settings/conciliation-stage`;
const WAIVERS = `${API}/public/psc-conciliation-waivers`;

interface ConciliationBody {
  deadline: string;
  hearing: { date: string; time: string; place: string } | null;
  scheduleCount: number;
  outcome: string | null;
  parties: string;
  commitments: string[];
  record: { fileName: string } | null;
  committee: { name: string }[];
}

interface CaseBody {
  process: { status: string };
  conciliation: ConciliationBody | null;
  documents: { kind: string }[];
  history: { toStatus: string; action: string }[];
  incident: { breachedAgreementProcess: { id: string } | null };
}

describe('Flujo PSC: conciliación previa ante el comité de convivencia (e2e)', () => {
  let scenario: PscScenario;
  let admin: string;
  let council: string;
  let committee: string;

  const http = () => scenario.http();
  const caseOf = async (processId: string, token = admin) =>
    (await http().get(`${PSC}/${processId}`).set(bearer(token)).expect(200))
      .body as CaseBody;
  const subjectsTo = (address: string) =>
    scenario.sentTo(address).map(({ subject }) => subject);
  const settle = () => scenario.email.waitForSent(scenario.email.sent.length);
  /** Los correos salen por eventos tras el commit: espera a que llegue uno a `address`. */
  const waitEmail = async (address: string, subject: string) => {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const found = scenario
        .sentTo(address)
        .find((message) => message.subject.includes(subject));
      if (found) return found;
      if (Date.now() > deadline) {
        const subjects = subjectsTo(address).join(' | ');
        throw new Error(`No llegó «${subject}» a ${address}: ${subjects}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  /** Registra un hecho con parte afectada y lo clasifica en «mascotas»: entra en conciliación. */
  const inConciliation = async (extra: Record<string, unknown> = {}) => {
    const { body } = await http()
      .post(PSC)
      .set(bearer(admin))
      .send({
        ...INCIDENT,
        propertyId: scenario.unitId,
        affectedPartyName: AFFECTED.name,
        affectedPartyEmail: AFFECTED.email,
        ...extra,
      })
      .expect(201);
    const processId = body.id as string;
    await scenario.classifyManually(processId, 'mascotas');
    return processId;
  };

  const hearingOn = (days: number) => ({
    date: addBusinessDays(todayInColombia(), days),
    time: '18:30',
    place: 'Salón comunal',
  });
  const schedule = (processId: string, hearing: object, token = committee) =>
    http()
      .post(`${PSC}/${processId}/conciliation/hearing`)
      .set(bearer(token))
      .send(hearing);

  /** Sube el acta (o el escrito de renuncia) y devuelve su id. */
  const uploadRecord = async (processId: string) => {
    const file = Buffer.from('%PDF-1.4 acta de conciliación');
    const { body: target } = await http()
      .post(`${PSC}/${processId}/conciliation/attachments`)
      .set(bearer(committee))
      .send({
        fileName: 'acta.pdf',
        contentType: 'application/pdf',
        sizeBytes: file.length,
      })
      .expect(201);
    scenario.storage.putDirect(
      target.uploadUrl as string,
      file,
      'application/pdf',
    );
    await http()
      .post(`${PSC}/${processId}/conciliation/attachments/${target.id}/confirm`)
      .set(bearer(committee))
      .expect(204);
    return target.id as string;
  };
  const recordOutcome = (processId: string, body: object) =>
    http()
      .post(`${PSC}/${processId}/conciliation/outcome`)
      .set(bearer(committee))
      .send(body);

  beforeAll(async () => {
    scenario = await createPscScenario([pscRule(), petsRule]);
    ({ admin, council } = scenario);
  });

  afterAll(async () => {
    await scenario.app.close();
  });

  describe('sin comité vigente', () => {
    let pendingId: string;

    it('no se habilita la etapa y la entrada en conciliación avisa a la administración y al Consejo (CA-23)', async () => {
      await http()
        .put(STAGE)
        .set(bearer(admin))
        .send({ enabled: true })
        .expect(409);

      pendingId = await inConciliation();
      const detail = await caseOf(pendingId);
      expect(detail.process.status).toBe('IN_CONCILIATION');
      expect(detail.conciliation).toMatchObject({
        hearing: null,
        outcome: null,
        committee: [],
      });
      expect(detail.conciliation!.parties).toContain(
        `${AFFECTED.name}, parte afectada`,
      );
      await waitEmail(COUNCIL_EMAIL, 'Conciliación sin comité');
      await waitEmail(PINOS.administratorEmail, 'Conciliación sin comité');
    });

    it('quien recibe después el rol del comité recibe el aviso de programar la audiencia (CA-23)', async () => {
      // La persona ya tiene una cuenta activa del conjunto (con otro rol) y luego entra al comité.
      const membershipId = await scenario.linkMember(
        COMMITTEE_MEMBER,
        'OPERADOR',
      );
      committee = await scenario.sessionOf(COMMITTEE_MEMBER.email);
      await http()
        .post(`${API}/tenant/members/${membershipId}/roles`)
        .set(bearer(admin))
        .field('role', 'COMITE_CONVIVENCIA')
        .expect(201);
      await waitEmail(
        COMMITTEE_MEMBER.email,
        'Programar audiencia de conciliación',
      );
    });
  });

  describe('habilitación de la etapa (CA-12)', () => {
    it('con comité se habilita y no se deshabilita mientras la tabla la exija', async () => {
      const { body } = await http()
        .put(STAGE)
        .set(bearer(admin))
        .send({ enabled: true })
        .expect(200);
      expect(body).toMatchObject({
        enabled: true,
        committee: [{ name: 'Lucía Paredes' }],
        requiringConducts: [{ key: 'mascotas', name: 'Mascotas sin correa' }],
      });
      const { body: disabled } = await http()
        .put(STAGE)
        .set(bearer(admin))
        .send({ enabled: false })
        .expect(409);
      expect(disabled.message).toContain('Mascotas sin correa');

      const { body: context } = await http()
        .get(`${API}/tenant/fine-schedules/context`)
        .set(bearer(admin))
        .expect(200);
      expect(context.conciliationStageEnabled).toBe(true);
    });

    it('solo quien configura el conjunto la cambia', async () => {
      await http()
        .put(STAGE)
        .set(bearer(committee))
        .send({ enabled: false })
        .expect(403);
    });
  });

  describe('programación, renuncia y regreso a la citación', () => {
    let processId: string;

    beforeAll(async () => {
      processId = await inConciliation();
      await settle();
    });

    it('la citación está bloqueada durante la etapa (CA-11)', async () => {
      await http()
        .get(`${PSC}/${processId}/summons/preview`)
        .set(bearer(council))
        .expect(409);
      await http()
        .post(`${PSC}/${processId}/summons`)
        .set(bearer(council))
        .expect(409);
    });

    it('valida la audiencia y solo el comité la programa', async () => {
      const { deadline } = (await caseOf(processId)).conciliation!;
      await schedule(processId, {
        ...hearingOn(1),
        date: '2020-01-01',
      }).expect(400);
      await schedule(processId, { ...hearingOn(1), date: deadline }).expect(
        400,
      );
      await schedule(processId, hearingOn(1), admin).expect(403);
      await schedule(processId, hearingOn(1), council).expect(403);
    });

    it('la invitación llega al responsable con su enlace de renuncia y a la parte afectada sin él (CA-16)', async () => {
      const before = scenario.email.sent.length;
      await schedule(processId, hearingOn(1)).expect(204);
      const invitation = await waitEmail(LESSEE.email, 'conciliación');
      expect(invitation.text).toContain('/conciliacion/renuncia?token=');
      expect(invitation.text).not.toContain('/expedientes/');
      expect(invitation.attachments?.length).toBe(1);
      const affected = await waitEmail(AFFECTED.email, 'conciliación');
      expect(affected.text).not.toContain('token=');
      await settle();
      // La invitación no genera copia informativa a la propietaria.
      expect(
        scenario.email.sent
          .slice(before)
          .some(({ to }) => to.includes(OWNER.email)),
      ).toBe(false);

      const detail = await caseOf(processId, committee);
      expect(detail.conciliation).toMatchObject({
        hearing: { time: '18:30', place: 'Salón comunal' },
        scheduleCount: 1,
      });
      expect(detail.documents.map(({ kind }) => kind)).toContain(
        SanctionDocumentKind.ConciliationInvitation,
      );
    });

    it('admite una sola reprogramación, que reemplaza el enlace anterior', async () => {
      const oldToken = scenario.email.lastTokenFor(LESSEE.email);
      await schedule(processId, hearingOn(2)).expect(204);
      await settle();
      await http()
        .post(`${WAIVERS}/validate`)
        .send({ token: oldToken })
        .expect(400);
      await schedule(processId, hearingOn(3)).expect(409);
    });

    it('la renuncia por el enlace devuelve el expediente a CLASIFICADO y cancela la audiencia (CA-22)', async () => {
      await waitEmail(LESSEE.email, 'conciliación');
      const token = scenario.email.lastTokenFor(LESSEE.email);
      const { body: view } = await http()
        .post(`${WAIVERS}/validate`)
        .send({ token })
        .expect(200);
      expect(view).toMatchObject({
        tenantName: PINOS.name,
        recipientName: 'Pedro Silva',
        open: true,
      });

      await http()
        .post(`${WAIVERS}/waive`)
        .send({ token, reason: 'Prefiero ir directo a descargos.' })
        .expect(204);
      await http().post(`${WAIVERS}/waive`).send({ token }).expect(400);

      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('CLASSIFIED');
      expect(detail.conciliation).toMatchObject({ outcome: 'WAIVED' });
      expect(detail.history.at(-1)).toMatchObject({
        action: 'CONCILIATION_WAIVED',
        toStatus: 'CLASSIFIED',
      });
      await waitEmail(AFFECTED.email, 'Cancelación de la audiencia');
      await waitEmail(
        COMMITTEE_MEMBER.email,
        'Audiencia de conciliación cancelada',
      );
      await waitEmail(COUNCIL_EMAIL, 'Fijar el valor de la multa');
    });

    it('terminada la etapa sin acuerdo, el Consejo ya puede citar (CA-11)', async () => {
      const { body } = await http()
        .get(`${PSC}/${processId}/summons/preview`)
        .set(bearer(council))
        .expect(200);
      expect(body.conciliationRequired).toBe(false);
      await http()
        .post(`${PSC}/${processId}/summons`)
        .set(bearer(council))
        .expect(201);
    });
  });

  describe('resultado registrado por el comité', () => {
    it('sin acta no se registra el resultado', async () => {
      const processId = await inConciliation();
      await schedule(processId, hearingOn(1)).expect(204);
      await recordOutcome(processId, {
        outcome: 'NO_AGREEMENT',
      }).expect(400);
      await recordOutcome(processId, {
        outcome: 'NO_AGREEMENT',
        recordAttachmentId: await uploadRecord(processId),
      }).expect(204);
      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('CLASSIFIED');
      expect(detail.conciliation).toMatchObject({
        outcome: 'NO_AGREEMENT',
        record: { fileName: 'acta.pdf' },
      });
    });

    it('la renuncia escrita se registra con su soporte aunque no haya audiencia', async () => {
      const processId = await inConciliation();
      await recordOutcome(processId, {
        outcome: 'WAIVED',
        recordAttachmentId: await uploadRecord(processId),
      }).expect(204);
      expect((await caseOf(processId)).process.status).toBe('CLASSIFIED');
    });

    it('con acuerdo el expediente queda CONCILIADO con su auto de cierre y no cuenta como antecedente (CA-11)', async () => {
      const processId = await inConciliation();
      await schedule(processId, hearingOn(1)).expect(204);
      await settle();
      await recordOutcome(processId, {
        outcome: 'AGREEMENT',
        recordAttachmentId: await uploadRecord(processId),
        commitments: [
          'Pasear a la mascota con correa.',
          'Recoger sus desechos.',
        ],
      }).expect(204);

      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('CONCILIATED');
      expect(detail.conciliation!.commitments).toHaveLength(2);
      const closure = await scenario.dataSource
        .getRepository(SanctionDocument)
        .findOneByOrFail({
          sanctionProcessId: processId,
          kind: SanctionDocumentKind.ClosureConciliated,
        });
      expect(closure.variables.conciliationCommitments).toBe(
        '1. Pasear a la mascota con correa.\n2. Recoger sus desechos.',
      );
      await waitEmail(LESSEE.email, 'cierre');
      await waitEmail(OWNER.email, 'cierre');
      await waitEmail(COUNCIL_EMAIL, 'Resultado de la conciliación');

      // Ya cerrado, el resultado no cambia.
      await recordOutcome(processId, {
        outcome: 'NO_AGREEMENT',
        recordAttachmentId: processId,
      }).expect(409);

      // Un hecho nuevo puede citar el acuerdo incumplido.
      const { body: unit } = await http()
        .get(`${PSC}/units/${scenario.unitId}`)
        .set(bearer(admin))
        .expect(200);
      expect(
        (unit.conciliatedCases as { id: string }[]).map(({ id }) => id),
      ).toContain(processId);
      const { body: breached } = await http()
        .post(PSC)
        .set(bearer(admin))
        .send({
          ...INCIDENT,
          propertyId: scenario.unitId,
          breachedAgreementProcessId: processId,
        })
        .expect(201);
      expect(
        (await caseOf(breached.id as string)).incident.breachedAgreementProcess,
      ).toMatchObject({ id: processId });
      // La conducta exige conciliar, pero el incumplimiento de un acuerdo no vuelve a la etapa.
      await scenario.classifyManually(breached.id as string, 'mascotas');
      const reopened = await caseOf(breached.id as string);
      expect(reopened.process.status).toBe('CLASSIFIED');
      expect(reopened.conciliation).toBeNull();
    });

    it('el acuerdo incumplido debe ser un expediente CONCILIADO de la unidad', async () => {
      const other = await scenario.register();
      await http()
        .post(PSC)
        .set(bearer(admin))
        .send({
          ...INCIDENT,
          propertyId: scenario.unitId,
          breachedAgreementProcessId: other,
        })
        .expect(400);
    });
  });

  describe('bandeja y vencimiento', () => {
    it('el comité ve sus conciliaciones y otro conjunto no las ve', async () => {
      const { body } = await http()
        .get(`${API}/tenant/psc-conciliations`)
        .set(bearer(committee))
        .expect(200);
      expect((body as unknown[]).length).toBeGreaterThanOrEqual(5);
      const { body: robles } = await http()
        .get(`${API}/tenant/psc-conciliations`)
        .set(bearer(scenario.otherAdmin))
        .expect(200);
      expect(robles).toEqual([]);
    });

    it('al vencer el plazo sin resultado la etapa se agota y vuelve a CLASIFICADO', async () => {
      const processId = await inConciliation();
      const sweeper = scenario.app.get(PscConciliationSweeper);
      expect((await sweeper.sweep()).advanced).toBe(0);

      const later = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
      const result = await sweeper.sweep(later);
      expect(result.failed).toBe(0);
      expect(result.advanced).toBeGreaterThanOrEqual(1);
      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('CLASSIFIED');
      expect(detail.conciliation).toMatchObject({ outcome: 'EXPIRED' });
      expect(detail.history.at(-1)).toMatchObject({
        action: 'CONCILIATION_TERM_EXPIRED',
      });
      await waitEmail(COUNCIL_EMAIL, 'Plazo de conciliación vencido');
      expect(subjectsTo(COUNCIL_EMAIL).length).toBeGreaterThan(0);
    });
  });
});
