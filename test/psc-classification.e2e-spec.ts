import { SanctionDocument } from '../src/modules/sanction-cases/entities/sanction-document.entity';
import {
  citationFixture,
  pscRule,
} from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import {
  ConciliationRequirement,
  NO_CONCILIATION_CONDITIONS,
} from '../src/modules/fine-assessment/rules/fine-rule';
import {
  bearer,
  COUNCIL_EMAIL,
  createPscScenario,
  INCIDENT as incident,
  LESSEE,
  PINOS,
  processBase,
  PSC,
  type PscScenario,
} from './utils/psc-scenario';

/** Conducta que exige la conciliación previa (la tabla se guarda directo: hoy la etapa no se habilita). */
const petsRule = pscRule({
  key: 'mascotas',
  conduct: { name: 'Mascotas sin correa', description: 'Mascotas sueltas.' },
  conciliation: {
    requirement: ConciliationRequirement.Required,
    conditions: NO_CONCILIATION_CONDITIONS,
    citations: [{ ...citationFixture, article: '20', numeral: null }],
  },
});

interface RunBody {
  id: string;
  status: string;
}

interface ClassificationBody extends RunBody {
  result: {
    outcome: string;
    conductKey: string | null;
    suggestions: {
      conductKey: string;
      calculation: { kind: string };
      conciliation: { required: boolean };
    }[];
  } | null;
}

interface PscCaseBody {
  process: { status: string };
  editable: boolean;
  classification: {
    conductKey: string;
    conductName: string;
    justification: string | null;
    confirmedByName: string | null;
    conciliation: { required: boolean; reason: string };
  } | null;
  documents: { kind: string; title: string; url: string }[];
  history: { toStatus: string; action: string; reason: string | null }[];
}

describe('Flujo PSC: clasificación y confirmación por el Consejo (e2e)', () => {
  let scenario: PscScenario;
  let dataSource: PscScenario['dataSource'];
  let email: PscScenario['email'];
  let llm: PscScenario['llm'];
  let admin: string;
  let otherAdmin: string;
  let council: string;
  let register: PscScenario['register'];
  let uploadEvidence: PscScenario['uploadEvidence'];
  let sentTo: PscScenario['sentTo'];

  const http = () => scenario.http();
  const classify = (processId: string) =>
    scenario.classify<ClassificationBody>(processId);
  const caseOf = async (processId: string, token = admin) =>
    (await http().get(`${PSC}/${processId}`).set(bearer(token)).expect(200))
      .body as PscCaseBody;

  beforeAll(async () => {
    scenario = await createPscScenario([pscRule(), petsRule]);
    ({
      dataSource,
      email,
      llm,
      admin,
      otherAdmin,
      council,
      register,
      uploadEvidence,
      sentTo,
    } = scenario);
  });

  afterAll(async () => {
    await scenario.app.close();
  });

  describe('con la propuesta del agente', () => {
    let processId: string;
    let classification: ClassificationBody;

    it('clasifica con IA y avisa al correo del Consejo (5.2)', async () => {
      processId = await register();
      await uploadEvidence(processId);
      const before = sentTo(COUNCIL_EMAIL).length;
      const sentBefore = email.sent.length;
      llm.respondWith({
        outcome: 'CLASSIFIED',
        conductKey: 'ruido',
        explanation: 'La minuta registra música a alto volumen.',
        modifiers: [],
        alternatives: [
          { conductKey: 'mascotas', difference: 'No hay animales.' },
        ],
        citations: [
          {
            documentLabel: 'D1',
            article: '12',
            numeral: null,
            page: null,
            excerpt: 'Se prohíbe el ruido.',
          },
        ],
        issues: [],
      });

      classification = await classify(processId);
      expect(classification.result).toMatchObject({
        outcome: 'CLASSIFIED',
        conductKey: 'ruido',
      });
      expect(classification.result!.suggestions).toEqual([
        expect.objectContaining({
          conductKey: 'ruido',
          calculation: expect.objectContaining({ kind: 'NON_PECUNIARY' }),
          conciliation: expect.objectContaining({ required: false }),
        }),
        expect.objectContaining({
          conductKey: 'mascotas',
          conciliation: expect.objectContaining({ required: true }),
        }),
      ]);

      await email.waitForSent(sentBefore + 1);
      const ready = sentTo(COUNCIL_EMAIL).slice(before);
      expect(ready).toEqual([
        expect.objectContaining({
          subject: expect.stringContaining('Clasificación lista para revisar'),
        }),
      ]);
    });

    it('muestra por conducta si habría conciliación y simula la elegida (CA-24)', async () => {
      const { body: options } = await http()
        .get(
          `${processBase(processId)}/fine-classification/options?classificationId=${classification.id}`,
        )
        .set(bearer(council))
        .expect(200);
      expect(
        (
          options as {
            conducts: { key: string; conciliation: { required: boolean } }[];
          }
        ).conducts.map(({ key, conciliation }) => [key, conciliation.required]),
      ).toEqual([
        ['ruido', false],
        ['mascotas', true],
      ]);

      const { body: simulation } = await http()
        .get(
          `${processBase(processId)}/fine-classification/simulation?conductKey=mascotas`,
        )
        .set(bearer(council))
        .expect(200);
      expect(simulation).toMatchObject({
        calculation: { kind: 'NON_PECUNIARY' },
        conciliation: { required: true },
      });
      await http()
        .get(
          `${processBase(processId)}/fine-classification/simulation?conductKey=inexistente`,
        )
        .set(bearer(council))
        .expect(400);
    });

    it('el administrador no confirma la clasificación (CA-10)', async () => {
      const { body } = await http()
        .post(`${PSC}/${processId}/classification`)
        .set(bearer(admin))
        .send({
          classificationId: classification.id,
          conductKey: 'ruido',
          modifierKeys: [],
        })
        .expect(403);
      expect(body.code).toBe('CAPABILITY_DENIED');
      await http()
        .post(`${PSC}/${processId}/discard`)
        .set(bearer(admin))
        .send({ reason: 'No procede.' })
        .expect(403);
    });

    it('apartarse de la propuesta exige justificación (CA-03)', async () => {
      await http()
        .post(`${PSC}/${processId}/classification`)
        .set(bearer(council))
        .send({
          classificationId: classification.id,
          conductKey: 'mascotas',
          modifierKeys: [],
        })
        .expect(400);
      expect((await caseOf(processId)).process.status).toBe('REGISTERED');
    });

    it('un consejero confirma sin acta: CLASIFICADO, auto de apertura y aviso interno', async () => {
      const sentBefore = email.sent.length;
      await http()
        .post(`${PSC}/${processId}/classification`)
        .set(bearer(council))
        .send({
          classificationId: classification.id,
          conductKey: 'ruido',
          modifierKeys: [],
        })
        .expect(204);

      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('CLASSIFIED');
      expect(detail.editable).toBe(false);
      expect(detail.classification).toMatchObject({
        conductKey: 'ruido',
        conductName: 'Ruido excesivo',
        justification: null,
        confirmedByName: 'Marta Ríos',
        conciliation: { required: false },
      });
      expect(detail.documents).toEqual([
        expect.objectContaining({ kind: 'PSC_OPENING_ORDER' }),
      ]);
      expect(detail.history.at(-1)).toMatchObject({
        toStatus: 'CLASSIFIED',
        action: 'CLASSIFICATION_CONFIRMED',
      });

      const document = await dataSource
        .getRepository(SanctionDocument)
        .findOneByOrFail({ sanctionProcessId: processId });
      expect(document.variables).toMatchObject({
        conduct: 'Ruido excesivo',
        respondentNames: 'Pedro Silva',
        respondentCapacity: 'arrendatario',
        reportSource: 'el personal de vigilancia',
        evidenceList:
          'P1. Minuta de vigilancia: Minuta del 18 de noviembre, folio 23 (PDF).',
      });
      expect(document.variables.nextStep).toMatch(/^ORDENAR la citación/);
      expect(JSON.stringify(document.variables)).not.toContain(
        'Jorge Vigilante',
      );

      // Aviso de clasificación confirmada (con el auto) y, sin conciliación,
      // el de «expediente listo para fijar el valor» al correo del Consejo.
      await email.waitForSent(sentBefore + 3);
      const notices = email.sent.slice(sentBefore);
      const confirmed = notices.filter(({ subject }) =>
        subject.includes('Clasificación confirmada'),
      );
      expect(confirmed.flatMap(({ to }) => to).sort()).toEqual(
        [COUNCIL_EMAIL, PINOS.administratorEmail].sort(),
      );
      for (const notice of confirmed) {
        expect(notice.attachments).toHaveLength(1);
      }
      expect(
        notices.filter(({ subject }) =>
          subject.includes('Fijar el valor de la multa'),
        ),
      ).toEqual([expect.objectContaining({ to: [COUNCIL_EMAIL] })]);
    });

    it('confirmado, ya no se edita, no se reclasifica ni se descarta', async () => {
      await http()
        .put(`${PSC}/${processId}`)
        .set(bearer(admin))
        .send(incident)
        .expect(409);
      await http()
        .post(`${processBase(processId)}/fine-classifications`)
        .set(bearer(admin))
        .expect(409);
      await http()
        .post(`${PSC}/${processId}/classification`)
        .set(bearer(council))
        .send({ conductKey: 'ruido', modifierKeys: [], justification: 'Otra.' })
        .expect(409);
      await http()
        .post(`${PSC}/${processId}/discard`)
        .set(bearer(council))
        .send({ reason: 'No procede.' })
        .expect(409);
      await http()
        .post(`${PSC}/${processId}/void`)
        .set(bearer(admin))
        .send({ reason: 'No procede.' })
        .expect(409);
    });

    it('otro conjunto no ve ni clasifica el expediente (CA-09)', async () => {
      await http()
        .get(`${processBase(processId)}/fine-classification/options`)
        .set(bearer(otherAdmin))
        .expect(404);
      await http()
        .post(`${processBase(processId)}/fine-classifications`)
        .set(bearer(otherAdmin))
        .expect(404);
    });
  });

  it('sin propuesta del agente, el Consejo clasifica a mano con justificación y guarda la conciliación (CA-02, CA-24)', async () => {
    const processId = await register();
    await http()
      .post(`${PSC}/${processId}/classification`)
      .set(bearer(council))
      .send({ conductKey: 'mascotas', modifierKeys: [] })
      .expect(400);
    await http()
      .post(`${PSC}/${processId}/classification`)
      .set(bearer(council))
      .send({
        conductKey: 'mascotas',
        modifierKeys: [],
        justification:
          'El agente no estaba disponible; el hecho es de mascotas.',
      })
      .expect(204);

    const detail = await caseOf(processId, council);
    expect(detail.classification?.conciliation.required).toBe(true);
    // CA-11: la entrada en la etapa es automática en la misma operación.
    expect(detail.process.status).toBe('IN_CONCILIATION');
    const document = await dataSource
      .getRepository(SanctionDocument)
      .findOneByOrFail({ sanctionProcessId: processId });
    expect(document.variables.nextStep).toBe(
      'REMITIR el caso al Comité de Convivencia para la conciliación previa exigida por Manual de convivencia, artículo 20, antes de la citación a descargos.',
    );
    expect(document.variables.evidenceList).toBe(
      'No se aportaron pruebas documentales; el hecho se sustenta en el reporte de el personal de vigilancia.',
    );
  });

  it('el Consejo descarta el proceso: ANULADO con su justificación y aviso', async () => {
    const processId = await register();
    const sentBefore = email.sent.length;
    await http()
      .post(`${PSC}/${processId}/discard`)
      .set(bearer(council))
      .send({ reason: 'El hecho no constituye una falta del manual.' })
      .expect(204);

    const detail = await caseOf(processId);
    expect(detail.process.status).toBe('VOIDED');
    expect(detail.history.at(-1)).toMatchObject({
      toStatus: 'VOIDED',
      action: 'CASE_DISCARDED',
      reason: 'El hecho no constituye una falta del manual.',
    });
    await email.waitForSent(sentBefore + 2);
    const notices = email.sent.slice(sentBefore);
    expect(notices.map(({ subject }) => subject)).toEqual([
      expect.stringContaining('Proceso descartado'),
      expect.stringContaining('Proceso descartado'),
    ]);
    expect(notices.some(({ to }) => to.includes(LESSEE.email))).toBe(false);

    await http()
      .post(`${processBase(processId)}/fine-classifications`)
      .set(bearer(admin))
      .expect(409);
  });
});
