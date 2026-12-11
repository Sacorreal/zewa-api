import { randomUUID } from 'node:crypto';
import { conceptFixture } from '../src/modules/defense-analysis/agent/defense-concept.fixtures';
import { FineUnit } from '../src/modules/fine-assessment/rules/fine-rule';
import { pscRule } from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../src/modules/sanction-cases/entities/sanction-document.entity';
import { SanctionCaseLinks } from '../src/modules/sanction-cases/links/sanction-case-links';
import { SanctionDeadlineSweeper } from '../src/modules/sanction-cases/timer/sanction-deadline.sweeper';
import { addBusinessDays } from '../src/utils/business-days';
import { todayInColombia } from '../src/utils/colombia-date';
import {
  API,
  bearer,
  LESSEE,
  OWNER,
  processBase,
  PSC,
  type PscScenario,
  createPscScenario,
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

const COUNCIL_SESSION = { minutesNumber: 'ACTA-12', sessionDate: '2026-12-01' };
const PAST = '2020-01-02';

interface CaseBody {
  process: { status: string };
  caseFile: {
    resolutionNumber: string | null;
    respondents: { name: string }[];
    respondentCapacity: string;
  };
  submissions: {
    kind: string;
    channel: string;
    filedOn: string;
    recordedByName: string | null;
    supportAttachmentId: string | null;
  }[];
  physicalSubmission: { kind: string; deadline: string } | null;
  councilRules: {
    noDefenseConceptRequired: boolean;
    noDefenseCanNotImpose: boolean;
  };
  decisions: { stage: string; decision: string }[];
}

describe('Flujo PSC: descargos, decisión y recursos (e2e)', () => {
  let scenario: PscScenario;
  let admin: string;
  let council: string;

  const http = () => scenario.http();
  const caseOf = async (processId: string) =>
    (
      await http()
        .get(`${processBase(processId)}/case`)
        .set(bearer(admin))
        .expect(200)
    ).body as CaseBody;
  const publicUrl = (processId: string) =>
    `${API}/public/sanction-cases/${scenario.app
      .get(SanctionCaseLinks)
      .tokenFor(processId)}`;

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

  /** Registra el hecho con su prueba, lo clasifica, fija el valor y cita. */
  const cited = async (conductKey: string) => {
    const processId = await scenario.register();
    await scenario.uploadEvidence(processId);
    await scenario.classifyManually(processId, conductKey);
    await http()
      .post(`${PSC}/${processId}/summons`)
      .set(bearer(council))
      .expect(201);
    await waitStatus(processId, 'AWAITING_DEFENSE');
    return processId;
  };

  const documentOf = (processId: string, kind: SanctionDocumentKind) =>
    scenario.dataSource
      .getRepository(SanctionDocument)
      .findOneByOrFail({ sanctionProcessId: processId, kind });

  /** Espera los correos con el asunto indicado desde `from`. */
  const waitMail = async (from: number, subject: string, count = 1) => {
    const deadline = Date.now() + 3_000;
    for (;;) {
      const found = scenario.email.sent
        .slice(from)
        .filter((mail) => mail.subject.includes(subject));
      if (found.length >= count) return found;
      if (Date.now() > deadline) throw new Error(`No llegó «${subject}»`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  /** Soporte escaneado del escrito físico (subida directa). */
  const uploadSupport = async (processId: string, route: string) => {
    const file = Buffer.from('%PDF-1.4 escrito radicado');
    const { body: target } = await http()
      .post(`${processBase(processId)}/attachments/${route}`)
      .set(bearer(admin))
      .send({
        fileName: 'radicado.pdf',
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
      .post(
        `${processBase(processId)}/attachments/${route}/${target.id}/confirm`,
      )
      .set(bearer(admin))
      .expect(204);
    return target.id as string;
  };

  const recordPhysical = (processId: string, body: Record<string, unknown>) =>
    http()
      .post(`${processBase(processId)}/submissions/physical`)
      .set(bearer(admin))
      .send(body);

  beforeAll(async () => {
    scenario = await createPscScenario([pscRule(), parkingRule]);
    ({ admin, council } = scenario);
  });

  afterAll(async () => {
    await scenario.app.close();
  });

  describe('descargos radicados en físico, asistencia IA y sanción', () => {
    let processId: string;
    const statement =
      'El vehículo estaba averiado y se movió apenas llegó la grúa.';

    it('la administración registra los descargos radicados en físico (CA-19)', async () => {
      processId = await cited('parqueo');
      const before = await caseOf(processId);
      expect(before.physicalSubmission).toMatchObject({ kind: 'DEFENSE' });
      expect(before.councilRules).toEqual({
        noDefenseConceptRequired: true,
        noDefenseCanNotImpose: true,
      });
      expect(before.caseFile).toMatchObject({
        respondentCapacity: 'LESSEE',
        respondents: [expect.objectContaining({ name: 'Pedro Silva' })],
      });

      const supportId = await uploadSupport(processId, 'defense');
      const today = todayInColombia();
      await recordPhysical(processId, {
        kind: 'DEFENSE',
        statement,
        filedOn: addBusinessDays(today, 1),
        supportAttachmentId: supportId,
      }).expect(400);
      await recordPhysical(processId, {
        kind: 'DEFENSE',
        statement,
        filedOn: today,
        supportAttachmentId: randomUUID(),
      }).expect(400);
      await http()
        .post(`${processBase(processId)}/submissions/physical`)
        .set(bearer(scenario.otherAdmin))
        .send({
          kind: 'DEFENSE',
          statement,
          filedOn: today,
          supportAttachmentId: supportId,
        })
        .expect(404);

      await recordPhysical(processId, {
        kind: 'DEFENSE',
        statement,
        filedOn: today,
        supportAttachmentId: supportId,
      }).expect(200);
      const reviewed = await waitStatus(processId, 'DEFENSE_REVIEW');
      expect(reviewed.submissions).toEqual([
        expect.objectContaining({
          kind: 'DEFENSE',
          channel: 'PHYSICAL',
          filedOn: today,
          recordedByName: expect.any(String),
          supportAttachmentId: supportId,
        }),
      ]);
      expect(reviewed.physicalSubmission).toBeNull();

      // Un solo escrito por etapa, por cualquier canal.
      await recordPhysical(processId, {
        kind: 'DEFENSE',
        statement,
        filedOn: today,
        supportAttachmentId: supportId,
      }).expect(409);
      await http()
        .post(`${publicUrl(processId)}/defense`)
        .send({ statement: 'Otra versión.' })
        .expect(409);
    });

    it('la asistencia IA analiza el hecho, sus pruebas y los descargos, sin capa de asamblea', async () => {
      scenario.llm.respondWith(conceptFixture());
      const { body } = await http()
        .post(`${processBase(processId)}/defense-analyses`)
        .set(bearer(council))
        .expect(202);
      const deadline = Date.now() + 5_000;
      for (;;) {
        const { body: run } = await http()
          .get(`${processBase(processId)}/defense-analyses/${body.id}`)
          .set(bearer(council))
          .expect(200);
        if (run.status !== 'RUNNING') {
          expect(run.status).toBe('COMPLETED');
          break;
        }
        if (Date.now() > deadline) throw new Error('El análisis no terminó');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }

      const request = scenario.llm.requests.at(-1)!;
      expect(request.system).toContain('proceso sancionatorio de convivencia');
      const texts = request.content.flatMap((part) =>
        part.type === 'text' ? [part.text] : [],
      );
      const prompt = texts.join('\n');
      expect(texts[0]).toContain('- Arrendatario: Pedro Silva');
      expect(texts[0]).toContain('- Conducta: Parqueo indebido');
      expect(prompt).toContain(
        'Pruebas del expediente aportadas por la administración',
      );
      expect(prompt).toContain('Minuta del 18 de noviembre, folio 23');
      expect(prompt).toContain(statement);
      expect(prompt).not.toContain('Jorge Vigilante');
      expect(prompt).not.toContain('asamblea del proceso');
    });

    it('el Consejo impone la sanción: resolución PSC motivada y oficio PSC con copia informativa', async () => {
      const sentBefore = scenario.email.sent.length;
      await http()
        .post(`${processBase(processId)}/decisions/defense`)
        .set(bearer(council))
        .send({
          ...COUNCIL_SESSION,
          decision: 'IMPOSE',
          concept: 'La avería no está acreditada con ningún soporte.',
        })
        .expect(200);
      const notified = await waitStatus(processId, 'APPEAL_WINDOW');
      expect(notified.caseFile.resolutionNumber).toMatch(/^RES-\d{4}-\d{3}$/);

      const resolution = await documentOf(
        processId,
        SanctionDocumentKind.SanctionResolutionWithDefense,
      );
      expect(resolution.title).toBe(
        'Resolución de sanción — proceso sancionatorio de convivencia',
      );
      expect(resolution.variables).toMatchObject({
        councilAuthorityBasis: expect.stringContaining('artículo 45'),
        councilConcept: 'La avería no está acreditada con ningún soporte.',
        defenseStatement: statement,
        respondentNames: 'Pedro Silva',
        conduct: 'Parqueo indebido',
      });

      const [remittance] = await waitMail(
        sentBefore,
        `Resolución de sanción ${notified.caseFile.resolutionNumber}`,
      );
      expect(remittance.to).toEqual([LESSEE.email]);
      expect(remittance.text).toContain('PRESENTAR REPOSICIÓN');
      expect(remittance.text).toContain('radicando su escrito en físico');
      const [copy] = await waitMail(sentBefore, 'COPIA INFORMATIVA');
      expect(copy.to).toEqual([OWNER.email]);
      expect(copy.text).not.toContain('PRESENTAR REPOSICIÓN');
    });

    it('la reposición rechazada confirma la sanción con su orden de ejecución', async () => {
      await http()
        .post(`${publicUrl(processId)}/appeal`)
        .send({ statement: 'Pido revocar: la grúa demoró.' })
        .expect(201);
      await waitStatus(processId, 'APPEAL_REVIEW');
      await http()
        .post(`${processBase(processId)}/decisions/appeal`)
        .set(bearer(council))
        .send({
          ...COUNCIL_SESSION,
          decision: 'DISMISS_APPEAL',
          concept: 'El recurso no aporta pruebas nuevas.',
        })
        .expect(200);
      await waitStatus(processId, 'JUDICIAL_WINDOW');
      const decision = await documentOf(
        processId,
        SanctionDocumentKind.AppealDismissed,
      );
      expect(decision.title).toBe(
        'Decisión del recurso de reposición — convivencia',
      );
      expect(decision.variables.enforcementOrder).toEqual(expect.any(String));
      expect(decision.variables.appealStatement).toBe(
        'Pido revocar: la grúa demoró.',
      );
    });
  });

  describe('sin descargos', () => {
    let processId: string;

    beforeAll(async () => {
      processId = await cited('parqueo');
      await scenario.dataSource.query(
        `UPDATE "sanction_case_files" SET "defense_deadline" = '${PAST}' WHERE "sanction_process_id" = $1`,
        [processId],
      );
      await scenario.app.get(SanctionDeadlineSweeper).sweep();
      await waitStatus(processId, 'AWAITING_RESOLUTION');
    });

    it('la resolución en bloque no aplica: exige el concepto del Consejo (CA-15)', async () => {
      const { body } = await http()
        .post(`${API}/tenant/sanction-processes/bulk`)
        .set(bearer(council))
        .send({
          action: 'NO_DEFENSE_RESOLUTION',
          processIds: [processId],
          ...COUNCIL_SESSION,
        })
        .expect(200);
      expect(body).toEqual([expect.objectContaining({ processId, ok: false })]);
      await http()
        .post(`${processBase(processId)}/decisions/no-defense`)
        .set(bearer(council))
        .send(COUNCIL_SESSION)
        .expect(400);
    });

    it('el Consejo no impone la sanción: resolución numerada y cierre', async () => {
      await http()
        .post(`${processBase(processId)}/decisions/no-defense`)
        .set(bearer(council))
        .send({
          ...COUNCIL_SESSION,
          decision: 'NOT_IMPOSE',
          concept: 'La minuta no identifica el vehículo.',
        })
        .expect(200);
      const closed = await waitStatus(processId, 'REVOKED');
      expect(closed.caseFile.resolutionNumber).toMatch(/^RES-\d{4}-\d{3}$/);
      expect(closed.decisions).toEqual([
        expect.objectContaining({
          stage: 'NO_DEFENSE',
          decision: 'NOT_IMPOSE',
        }),
      ]);
      const resolution = await documentOf(
        processId,
        SanctionDocumentKind.NoSanctionResolution,
      );
      expect(resolution.variables).toMatchObject({
        resolutionNumber: closed.caseFile.resolutionNumber,
        councilConcept: 'La minuta no identifica el vehículo.',
        defenseSummary: expect.stringContaining('no presentó descargos'),
      });
      await documentOf(processId, SanctionDocumentKind.ClosureRevoked);
    });
  });

  it('medida no pecuniaria: sin descargos se impone motivada y la reposición la revoca (hecho probado)', async () => {
    const processId = await cited('ruido');
    await scenario.dataSource.query(
      `UPDATE "sanction_case_files" SET "defense_deadline" = '${PAST}' WHERE "sanction_process_id" = $1`,
      [processId],
    );
    await scenario.app.get(SanctionDeadlineSweeper).sweep();
    await waitStatus(processId, 'AWAITING_RESOLUTION');

    const sentBefore = scenario.email.sent.length;
    await http()
      .post(`${processBase(processId)}/decisions/no-defense`)
      .set(bearer(council))
      .send({
        ...COUNCIL_SESSION,
        decision: 'IMPOSE',
        concept: 'La minuta y la queja acreditan el ruido.',
      })
      .expect(200);
    const notified = await waitStatus(processId, 'APPEAL_WINDOW');
    const resolution = await documentOf(
      processId,
      SanctionDocumentKind.SanctionResolutionWithoutDefense,
    );
    expect(resolution.variables).toMatchObject({
      sanctionDescription: 'amonestación escrita',
      councilConcept: 'La minuta y la queja acreditan el ruido.',
    });
    const [remittance] = await waitMail(
      sentBefore,
      `Resolución de sanción ${notified.caseFile.resolutionNumber}`,
    );
    expect(remittance.text).toContain('amonestación escrita');

    await http()
      .post(`${publicUrl(processId)}/appeal`)
      .send({ statement: 'Ese día no estaba en el conjunto.' })
      .expect(201);
    await waitStatus(processId, 'APPEAL_REVIEW');
    await http()
      .post(`${processBase(processId)}/decisions/appeal`)
      .set(bearer(council))
      .send({
        ...COUNCIL_SESSION,
        decision: 'GRANT_APPEAL',
        concept: 'El tiquete de viaje prueba la ausencia.',
      })
      .expect(200);
    await waitStatus(processId, 'REVOKED');
    const granted = await documentOf(
      processId,
      SanctionDocumentKind.AppealGranted,
    );
    expect(granted.variables.councilConcept).toBe(
      'El tiquete de viaje prueba la ausencia.',
    );
  });
});
