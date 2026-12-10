import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { FineSchedule } from '../src/modules/fine-assessment/entities/fine-schedule.entity';
import {
  citationFixture,
  pscRule,
} from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import {
  ConciliationRequirement,
  NO_CONCILIATION_CONDITIONS,
} from '../src/modules/fine-assessment/rules/fine-rule';
import { SanctionDocument } from '../src/modules/sanction-cases/entities/sanction-document.entity';
import { Tenant } from '../src/modules/tenants/entities/tenant.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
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
const ADMIN_PASSWORD = 'Clave-Administrador-2026';
const PERSON_PASSWORD = 'Clave-Persona-2026';
const COUNCIL_EMAIL = 'consejo@pinos.test';
const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
  code: 'PIN',
};
const ROBLES = {
  name: 'Conjunto Los Robles',
  taxId: '800197268-4',
  administratorEmail: 'admin@robles.test',
  code: 'ROB',
};
const OWNER = { firstName: 'Ana', lastName: 'Gómez', email: 'ana@pinos.test' };
const LESSEE = {
  firstName: 'Pedro',
  lastName: 'Silva',
  email: 'pedro@pinos.test',
};
const COUNCILLOR = {
  firstName: 'Marta',
  lastName: 'Ríos',
  email: 'marta@pinos.test',
};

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
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let llm: FakeLlmProvider;
  let rootToken: string;
  let admin: string;
  let otherAdmin: string;
  let council: string;
  let tenantId: string;
  let unitId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const PSC = `${API}/tenant/psc-cases`;
  const processBase = (processId: string) =>
    `${API}/tenant/sanction-processes/${processId}`;

  const incident = {
    occurredOn: '2026-11-18',
    timeKind: 'EXACT',
    timeFrom: '23:30',
    place: 'Balcón del apartamento',
    reportSource: 'SECURITY',
    reporterName: 'Jorge Vigilante',
    offenderCapacity: 'LESSEE',
    description:
      'A las 11:30 p. m. se reportó música a alto volumen; el vigilante dejó constancia en la minuta.',
  };

  const caseOf = async (processId: string, token = admin) =>
    (await http().get(`${PSC}/${processId}`).set(bearer(token)).expect(200))
      .body as PscCaseBody;

  const createClient = async (client: typeof PINOS) => {
    await http()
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
    return (
      await http()
        .post(`${API}/auth/login/administrator`)
        .send({ nit: client.taxId, password: ADMIN_PASSWORD })
        .expect(200)
    ).body.tokens.accessToken as string;
  };

  const sessionOf = async (userEmail: string) => {
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: userEmail });
    await dataSource.getRepository(User).update(user.id, {
      passwordHash: await new PasswordHasher().hash(PERSON_PASSWORD),
      status: UserStatus.Active,
    });
    await dataSource
      .getRepository(Membership)
      .update(
        { userId: user.id, status: MembershipStatus.Pending },
        { status: MembershipStatus.Active },
      );
    const { body } = await http()
      .post(`${API}/auth/login/resident`)
      .send({ email: userEmail, password: PERSON_PASSWORD })
      .expect(200);
    return body.tokens.accessToken as string;
  };

  const register = async () => {
    const { body } = await http()
      .post(PSC)
      .set(bearer(admin))
      .send({ ...incident, propertyId: unitId })
      .expect(201);
    return body.id as string;
  };

  const uploadEvidence = async (processId: string) => {
    const file = Buffer.from('%PDF-1.4 minuta de vigilancia');
    const { body: target } = await http()
      .post(`${PSC}/${processId}/evidence`)
      .set(bearer(admin))
      .send({
        kind: 'SECURITY_LOG',
        description: 'Minuta del 18 de noviembre, folio 23',
        fileName: 'minuta.pdf',
        contentType: 'application/pdf',
        sizeBytes: file.length,
      })
      .expect(201);
    storage.putDirect(target.uploadUrl as string, file, 'application/pdf');
    await http()
      .post(`${PSC}/${processId}/evidence/${target.id}/confirm`)
      .set(bearer(admin))
      .expect(204);
  };

  const classify = async (processId: string, token = admin) => {
    const { body } = await http()
      .post(`${processBase(processId)}/fine-classifications`)
      .set(bearer(token))
      .expect(202);
    const deadline = Date.now() + 3_000;
    for (;;) {
      const { body: run } = await http()
        .get(`${processBase(processId)}/fine-classifications/${body.id}`)
        .set(bearer(token))
        .expect(200);
      if ((run as RunBody).status !== 'RUNNING') {
        return run as ClassificationBody;
      }
      if (Date.now() > deadline) throw new Error('El agente no terminó');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  const sentTo = (address: string) =>
    email.sent.filter(({ to }) => to.includes(address));

  beforeAll(async () => {
    ({ app, dataSource, email, storage, llm } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    rootToken = (await http().post(`${API}/auth/login`).send(ROOT).expect(200))
      .body.tokens.accessToken as string;
    admin = await createClient(PINOS);
    otherAdmin = await createClient(ROBLES);
    ({ id: tenantId } = await dataSource
      .getRepository(Tenant)
      .findOneByOrFail({ code: PINOS.code }));

    const { body: structure } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(admin))
      .expect(200);
    const [unit101, unit102] = (structure as StructureBody).sections[0].units;
    unitId = unit101.id;
    await http()
      .post(`${API}/tenant/properties/${unitId}/occupants`)
      .set(bearer(admin))
      .send({ ...OWNER, relation: 'OWNER' })
      .expect(201);
    await http()
      .patch(`${API}/tenant/properties/${unitId}`)
      .set(bearer(admin))
      .send({ monthlyFee: 300_000, occupancy: 'LEASED' })
      .expect(200);
    await http()
      .post(`${API}/tenant/properties/${unitId}/occupants`)
      .set(bearer(admin))
      .send({ ...LESSEE, relation: 'LESSEE' })
      .expect(201);

    // Consejo: Marta (propietaria del 102) acepta la presidencia.
    await http()
      .post(`${API}/tenant/properties/${unit102.id}/occupants`)
      .set(bearer(admin))
      .send({ ...COUNCILLOR, relation: 'OWNER' })
      .expect(201);
    const { body: candidates } = await http()
      .get(`${API}/tenant/council/candidates?propertyId=${unit102.id}`)
      .set(bearer(admin))
      .expect(200);
    await http()
      .post(`${API}/tenant/council`)
      .set(bearer(admin))
      .send({ occupantId: candidates[0].occupantId, role: 'PRESIDENTE' })
      .expect(201);
    await email.waitForSent(email.sent.length);
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(COUNCILLOR.email) })
      .expect(200);
    council = await sessionOf(COUNCILLOR.email);
    await http()
      .put(`${API}/tenant/council/settings`)
      .set(bearer(admin))
      .send({ notificationEmail: COUNCIL_EMAIL })
      .expect(200);

    await http()
      .put(`${API}/tenant/sanction-settings/council-authority`)
      .set(bearer(admin))
      .send({
        document: 'Reglamento de Propiedad Horizontal',
        article: '45',
        numeral: '3',
      })
      .expect(200);
    await http()
      .post(`${API}/tenant/documents`)
      .set(bearer(admin))
      .field('name', 'Manual de convivencia')
      .attach('file', Buffer.from('%PDF-1.7 manual'), {
        filename: 'manual.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    await dataSource.getRepository(FineSchedule).save({
      tenantId,
      assemblyId: null,
      version: 1,
      rules: [pscRule(), petsRule],
      sourceFingerprints: [],
      proposalId: null,
      justification: null,
      confirmedById: (
        await dataSource
          .getRepository(User)
          .findOneByOrFail({ email: PINOS.administratorEmail })
      ).id,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('con la propuesta del agente', () => {
    let processId: string;
    let classification: ClassificationBody;

    it('clasifica con IA y avisa al correo del Consejo (5.2)', async () => {
      processId = await register();
      await uploadEvidence(processId);
      const before = sentTo(COUNCIL_EMAIL).length;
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

      await email.waitForSent(email.sent.length + 1);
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

      await email.waitForSent(sentBefore + 2);
      const notices = email.sent.slice(sentBefore);
      expect(notices.flatMap(({ to }) => to).sort()).toEqual(
        [COUNCIL_EMAIL, PINOS.administratorEmail].sort(),
      );
      for (const notice of notices) {
        expect(notice.subject).toContain('Clasificación confirmada');
        expect(notice.attachments).toHaveLength(1);
      }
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
