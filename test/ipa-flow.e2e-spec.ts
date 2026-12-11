import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { judicialDeadlines } from '../src/modules/sanction-cases/case-deadlines';
import { SanctionCaseLinks } from '../src/modules/sanction-cases/links/sanction-case-links';
import { SanctionDeadlineSweeper } from '../src/modules/sanction-cases/timer/sanction-deadline.sweeper';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import { todayInColombia } from '../src/utils/colombia-date';
import type {
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import type { StructureBody } from './utils/structure';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'Clave-Administrador-2026';
const PERSON_PASSWORD = 'Clave-Persona-2026';
const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
  code: 'PIN',
};
const OWNERS = {
  '101': { firstName: 'Ana', lastName: 'Gómez', email: 'ana@pinos.test' },
  '102': { firstName: 'Luis', lastName: 'Pérez', email: 'luis@pinos.test' },
  '103': { firstName: 'Marta', lastName: 'Ríos', email: 'marta@pinos.test' },
} as const;
const ACCOUNTANT = {
  email: 'contadora@pinos.test',
  firstName: 'Carolina',
  lastName: 'Mejía',
};
const COUNCIL_SESSION = { minutesNumber: 'ACTA-07', sessionDate: '2026-04-10' };
const PAST = '2020-01-02';

interface CaseBody {
  process: { id: string; code: string; status: string };
  caseFile: {
    defenseDeadline: string | null;
    resolutionNumber: string | null;
    appealOutcome: string | null;
    accountingVoucher: string | null;
    judicialDeadline: string | null;
    accountingChargeOn: string | null;
  };
  assessment: { amount: number } | null;
  timer: { deadline: string } | null;
  documents: {
    kind: string;
    deliveries: { status: string }[];
    notifiedOn: string | null;
  }[];
  attachments: { origin: string }[];
  submissions: { kind: string }[];
  decisions: { stage: string; decision: string }[];
  history: { toStatus: string }[];
}

interface BatchBody {
  id: string;
  status: string;
  blockedCount: number;
  items: {
    id: string;
    unit: string;
    assessment:
      | { kind: 'ASSESSED'; amount: number }
      | { kind: 'BLOCKED'; missing: string[] };
  }[];
}

describe('Flujo IPA (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let rootToken: string;
  let admin: string;
  let council: string;
  let accountant: string;
  let assemblyId: string;
  const units: Record<string, string> = {};
  const processes: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const caseUrl = (processId: string) =>
    `${API}/tenant/sanction-processes/${processId}`;
  const publicUrl = (processId: string) =>
    `${API}/public/sanction-cases/${app.get(SanctionCaseLinks).tokenFor(processId)}`;

  const caseOf = async (processId: string) =>
    (
      await http()
        .get(`${caseUrl(processId)}/case`)
        .set(bearer(admin))
        .expect(200)
    ).body as CaseBody;

  /** La notificación avanza el expediente por eventos, fuera de la petición. */
  const waitCase = async (
    processId: string,
    reached: (current: CaseBody) => boolean,
    expected: string,
  ) => {
    const deadline = Date.now() + 5_000;
    for (;;) {
      const current = await caseOf(processId);
      if (reached(current)) return current;
      if (Date.now() > deadline) {
        throw new Error(
          `El expediente quedó en ${current.process.status}, se esperaba ${expected}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };

  const waitStatus = (processId: string, status: string) =>
    waitCase(processId, (current) => current.process.status === status, status);

  /** Lleva fechas del expediente al pasado (simula el paso del tiempo). */
  const expire = (processId: string, ...columns: string[]) =>
    dataSource.query(
      `UPDATE "sanction_case_files" SET ${columns
        .map((column) => `"${column}" = '${PAST}'`)
        .join(', ')} WHERE "sanction_process_id" = $1`,
      [processId],
    );

  const sweep = () => app.get(SanctionDeadlineSweeper).sweep();

  /** Activa la cuenta de una persona del censo para que inicie sesión. */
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

  const uploadAssemblyDocument = async (type: string) => {
    const pdf = Buffer.from(`%PDF-1.4 ${type}`);
    const { body: target } = await http()
      .post(`${API}/tenant/assemblies/${assemblyId}/documents`)
      .set(bearer(admin))
      .send({
        type,
        fileName: `${type.toLowerCase()}.pdf`,
        contentType: 'application/pdf',
        sizeBytes: pdf.length,
      })
      .expect(201);
    storage.putDirect(target.uploadUrl as string, pdf, 'application/pdf');
    await http()
      .post(
        `${API}/tenant/assemblies/${assemblyId}/documents/${target.id}/confirm`,
      )
      .set(bearer(admin))
      .expect(200);
  };

  beforeAll(async () => {
    ({ app, dataSource, email, storage } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    rootToken = (await http().post(`${API}/auth/login`).send(ROOT).expect(200))
      .body.tokens.accessToken as string;

    await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', PINOS.name)
      .field('taxId', PINOS.taxId)
      .field('administratorEmail', PINOS.administratorEmail)
      .field('code', PINOS.code)
      .attach(
        'structure',
        Buffer.from('torre;apartamento\n3;101\n3;102\n3;103'),
        { filename: 'estructura.csv', contentType: 'text/csv' },
      )
      .expect(201);
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(PINOS.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    admin = (
      await http()
        .post(`${API}/auth/login/administrator`)
        .send({ nit: PINOS.taxId, password: ADMIN_PASSWORD })
        .expect(200)
    ).body.tokens.accessToken as string;

    await http()
      .patch(`${API}/tenant/profile`)
      .set(bearer(admin))
      .field('name', PINOS.name)
      .field('address', 'Calle 1 # 2-3')
      .field('city', 'Bogotá')
      .field('phone', '601 555 1234')
      .field('contactEmail', 'administracion@pinos.test')
      .expect(200);
    const { body: structure } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(admin))
      .expect(200);
    for (const { id, unit } of (structure as StructureBody).sections[0].units) {
      units[unit] = id;
    }
    for (const unit of ['101', '102']) {
      await http()
        .patch(`${API}/tenant/properties/${units[unit]}`)
        .set(bearer(admin))
        .send({ monthlyFee: 300_000 })
        .expect(200);
    }
    for (const [unit, owner] of Object.entries(OWNERS)) {
      await http()
        .post(`${API}/tenant/properties/${units[unit]}/occupants`)
        .set(bearer(admin))
        .send({ ...owner, relation: 'OWNER' })
        .expect(201);
    }
    await http()
      .put(`${API}/tenant/sanction-settings/ipa-fine`)
      .set(bearer(admin))
      .send({ unit: 'INSTALLMENTS', value: 1, basis: 'Reglamento, art. 50.' })
      .expect(200);

    // Consejo: Marta (propietaria del 103) acepta la presidencia.
    const { body: candidates } = await http()
      .get(`${API}/tenant/council/candidates?propertyId=${units['103']}`)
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
      .send({ token: email.lastTokenFor(OWNERS['103'].email) })
      .expect(200);
    await http()
      .put(`${API}/tenant/council/settings`)
      .set(bearer(admin))
      .send({ notificationEmail: 'consejo@pinos.test' })
      .expect(200);
    council = await sessionOf(OWNERS['103'].email);

    await http()
      .post(`${API}/tenant/members`)
      .set(bearer(admin))
      .field('email', ACCOUNTANT.email)
      .field('firstName', ACCOUNTANT.firstName)
      .field('lastName', ACCOUNTANT.lastName)
      .field('role', 'CONTADOR')
      .field('counterpartyType', 'PERSON')
      .field('counterpartyName', 'Carolina Mejía')
      .field('contractSubject', 'Contabilidad del conjunto')
      .expect(201);
    accountant = await sessionOf(ACCOUNTANT.email);

    ({ id: assemblyId } = (
      await http()
        .post(`${API}/tenant/assemblies`)
        .set(bearer(admin))
        .send({ type: 'ORDINARY', heldOn: '2026-03-15' })
        .expect(201)
    ).body as { id: string });
  });

  afterAll(async () => {
    await app.close();
  });

  it('solo abre listados de una asamblea cerrada', async () => {
    const { body } = await http()
      .post(`${API}/tenant/ipa-batches`)
      .set(bearer(admin))
      .send({ assemblyId })
      .expect(409);
    expect(body.message).toContain('asamblea cerrada');

    for (const type of ['CONVOCATION', 'ATTENDANCE', 'MINUTES']) {
      await uploadAssemblyDocument(type);
    }
    await http()
      .post(`${API}/tenant/assemblies/${assemblyId}/close`)
      .set(bearer(admin))
      .expect(200);
    const { body: eligible } = await http()
      .get(`${API}/tenant/ipa-batches/eligible-assemblies`)
      .set(bearer(admin))
      .expect(200);
    expect(eligible).toEqual([expect.objectContaining({ id: assemblyId })]);
  });

  it('arma el listado, muestra la tasación y bloquea la unidad sin cuota', async () => {
    const { body: batch } = await http()
      .post(`${API}/tenant/ipa-batches`)
      .set(bearer(admin))
      .send({ assemblyId })
      .expect(201);
    const batchUrl = `${API}/tenant/ipa-batches/${batch.id}`;
    for (const unit of ['101', '103']) {
      await http()
        .post(`${batchUrl}/items`)
        .set(bearer(admin))
        .send({
          propertyId: units[unit],
          reason: 'No asistió ni otorgó poder.',
        })
        .expect(201);
    }
    await http()
      .post(`${batchUrl}/items/import`)
      .set(bearer(admin))
      .attach(
        'file',
        Buffer.from('torre;apartamento;motivo\n3;102;No asistió.'),
        { filename: 'ipa.csv', contentType: 'text/csv' },
      )
      .expect(200);

    let detail = (await http().get(batchUrl).set(bearer(admin)).expect(200))
      .body as BatchBody;
    const byUnit = Object.fromEntries(detail.items.map((i) => [i.unit, i]));
    expect(byUnit['101'].assessment).toMatchObject({
      kind: 'ASSESSED',
      amount: 300_000,
    });
    expect(byUnit['103'].assessment.kind).toBe('BLOCKED');
    expect(detail.blockedCount).toBe(1);

    const { body: blocked } = await http()
      .post(`${batchUrl}/confirm`)
      .set(bearer(admin))
      .expect(409);
    expect(JSON.stringify(blocked.message)).toContain('cuota de expensa común');

    await http()
      .delete(`${batchUrl}/items/${byUnit['103'].id}`)
      .set(bearer(admin))
      .expect(200);

    // Prueba de la administración para el 101 (subida directa).
    const evidence = Buffer.from('%PDF-1.4 lista de asistencia');
    const { body: target } = await http()
      .post(`${batchUrl}/items/${byUnit['101'].id}/evidence`)
      .set(bearer(admin))
      .send({
        fileName: 'asistencia.pdf',
        contentType: 'application/pdf',
        sizeBytes: evidence.length,
      })
      .expect(201);
    storage.putDirect(target.uploadUrl as string, evidence, 'application/pdf');
    await http()
      .post(`${batchUrl}/items/${byUnit['101'].id}/evidence/confirm`)
      .set(bearer(admin))
      .expect(204);

    const sentBefore = email.sent.length;
    const { body: confirmed } = await http()
      .post(`${batchUrl}/confirm`)
      .set(bearer(admin))
      .expect(200);
    expect(confirmed.processes).toHaveLength(2);
    for (const { id, unitLocation } of confirmed.processes as {
      id: string;
      unitLocation: string;
    }[]) {
      processes[unitLocation.endsWith('101') ? '101' : '102'] = id;
    }

    detail = (await http().get(batchUrl).set(bearer(admin)).expect(200))
      .body as BatchBody;
    expect(detail.status).toBe('CONFIRMED');
    await http()
      .post(`${batchUrl}/items`)
      .set(bearer(admin))
      .send({ propertyId: units['103'], reason: 'Otro' })
      .expect(409);

    // Citación al propietario con la prueba adjunta y aviso al Consejo.
    await email.waitForSent(sentBefore + 4);
    const summons = email.sent.find(
      ({ to, subject }) =>
        to.includes(OWNERS['101'].email) && subject.startsWith('NOTIFICACIÓN'),
    )!;
    expect(summons.attachments?.map(({ filename }) => filename)).toEqual(
      expect.arrayContaining(['asistencia.pdf']),
    );
    expect(summons.text).toContain('PRESENTAR DESCARGOS');
    expect(email.sent.some(({ to }) => to.includes('consejo@pinos.test'))).toBe(
      true,
    );
  });

  it('la notificación abre el plazo de descargos y fija la tasación', async () => {
    const opened = await waitStatus(processes['101'], 'AWAITING_DEFENSE');
    expect(opened.assessment).toMatchObject({ amount: 300_000 });
    expect(opened.caseFile.defenseDeadline).not.toBeNull();
    expect(opened.documents[0]).toMatchObject({ kind: 'SUMMONS' });
    expect(opened.documents[0].notifiedOn).not.toBeNull();
    expect(opened.attachments).toEqual([
      expect.objectContaining({ origin: 'ADMIN_EVIDENCE' }),
    ]);
    await waitStatus(processes['102'], 'AWAITING_DEFENSE');
  });

  it('en IPA los propietarios son los responsables y no hay copias informativas', async () => {
    const [caseFile] = await dataSource.query<
      { respondent_capacity: string; respondents: unknown; owners: unknown }[]
    >(
      `SELECT "respondent_capacity", "respondents", "owners" FROM "sanction_case_files" WHERE "sanction_process_id" = $1`,
      [processes['101']],
    );
    expect(caseFile.respondent_capacity).toBe('OWNER');
    expect(caseFile.respondents).toEqual(caseFile.owners);
    const copies = await dataSource.query<unknown[]>(
      `SELECT 1 FROM "sanction_notifications" WHERE "recipient_role" IN ('LESSEE', 'OWNER_COPY', 'PROXY_COPY')`,
    );
    expect(copies).toHaveLength(0);
  });

  it('el propietario consulta el expediente y presenta descargos una sola vez', async () => {
    const { body: view } = await http()
      .get(publicUrl(processes['101']))
      .expect(200);
    expect(view).toMatchObject({
      tenant: { name: PINOS.name },
      status: 'AWAITING_DEFENSE',
      defenseForm: { open: true },
      appealForm: { open: false },
    });
    expect(
      (view.documents as { kind: string }[]).map(({ kind }) => kind),
    ).toEqual(['SUMMONS']);

    await http()
      .post(`${publicUrl(processes['101'])}/defense`)
      .send({ statement: 'Estaba incapacitada el día de la asamblea.' })
      .expect(201);
    await http()
      .post(`${publicUrl(processes['101'])}/defense`)
      .send({ statement: 'Otra vez.' })
      .expect(409);
    await http()
      .get(`${API}/public/sanction-cases/${processes['101']}.firma-falsa`)
      .expect(404);
    expect((await caseOf(processes['101'])).process.status).toBe(
      'DEFENSE_REVIEW',
    );
  });

  it('solo el Consejo decide: impone la sanción y expide la resolución', async () => {
    const decision = {
      ...COUNCIL_SESSION,
      decision: 'IMPOSE',
      concept: 'Los descargos no acreditan una causa justificada.',
    };
    const { body: denied } = await http()
      .post(`${caseUrl(processes['101'])}/decisions/defense`)
      .set(bearer(admin))
      .send(decision)
      .expect(403);
    expect(denied.code).toBe('CAPABILITY_DENIED');

    await http()
      .post(`${caseUrl(processes['101'])}/decisions/defense`)
      .set(bearer(council))
      .send(decision)
      .expect(200);
    const notified = await waitStatus(processes['101'], 'APPEAL_WINDOW');
    expect(notified.caseFile.resolutionNumber).toMatch(/^RES-\d{4}-001$/);
    expect(notified.decisions).toEqual([
      expect.objectContaining({ stage: 'DEFENSE', decision: 'IMPOSE' }),
    ]);
  });

  it('la reposición rechazada sigue a la verificación judicial y al cargue', async () => {
    await http()
      .post(`${publicUrl(processes['101'])}/appeal`)
      .send({ statement: 'Solicito revocar la sanción.' })
      .expect(201);
    await waitStatus(processes['101'], 'APPEAL_REVIEW');
    await http()
      .post(`${caseUrl(processes['101'])}/decisions/appeal`)
      .set(bearer(council))
      .send({
        ...COUNCIL_SESSION,
        decision: 'DISMISS_APPEAL',
        concept: 'El recurso no aporta hechos nuevos.',
      })
      .expect(200);
    await waitStatus(processes['101'], 'JUDICIAL_WINDOW');
    // El mes para acudir al juez corre desde la notificación de la respuesta.
    const notified = await waitCase(
      processes['101'],
      (current) => current.caseFile.judicialDeadline !== null,
      'el plazo judicial fijado por la notificación del rechazo',
    );
    expect(notified.caseFile).toMatchObject(
      judicialDeadlines(todayInColombia()),
    );

    await expire(processes['101'], 'judicial_deadline', 'accounting_charge_on');
    expect(await sweep()).toMatchObject({ failed: 0 });
    await waitStatus(processes['101'], 'JUDICIAL_INQUIRY');

    await http()
      .post(`${caseUrl(processes['101'])}/judicial-inquiry`)
      .set(bearer(council))
      .send({ filed: false })
      .expect(200);
    const ordered = await waitStatus(processes['101'], 'CHARGE_ORDERED');
    expect(ordered.caseFile.appealOutcome).toBeTruthy();
    expect(ordered.documents.map(({ kind }) => kind)).toContain(
      'ACCOUNTING_ORDER',
    );
  });

  it('el administrador carga la sanción y el contador registra el pago', async () => {
    await http()
      .post(`${caseUrl(processes['101'])}/accounting/paid`)
      .set(bearer(admin))
      .send({ accountingVoucher: 'RC-1001' })
      .expect(403);
    await http()
      .post(`${caseUrl(processes['101'])}/accounting/charge`)
      .set(bearer(accountant))
      .expect(403);

    await http()
      .post(`${caseUrl(processes['101'])}/accounting/charge`)
      .set(bearer(admin))
      .expect(200);
    await http()
      .post(`${caseUrl(processes['101'])}/accounting/pending-payment`)
      .set(bearer(accountant))
      .expect(200);
    await http()
      .post(`${caseUrl(processes['101'])}/accounting/paid`)
      .set(bearer(accountant))
      .send({ accountingVoucher: 'RC-1001' })
      .expect(200);

    const paid = await caseOf(processes['101']);
    expect(paid.process.status).toBe('PAID');
    expect(paid.caseFile.accountingVoucher).toBe('RC-1001');
    expect(paid.documents.map(({ kind }) => kind)).toContain('CLOSURE_PAID');
    expect(paid.history.map(({ toStatus }) => toStatus)).toEqual([
      'AWAITING_DEFENSE',
      'DEFENSE_REVIEW',
      'RESOLUTION_NOTIFICATION',
      'APPEAL_WINDOW',
      'APPEAL_REVIEW',
      'JUDICIAL_WINDOW',
      'JUDICIAL_INQUIRY',
      'FIRM',
      'CHARGE_ORDERED',
      'CHARGED',
      'PENDING_PAYMENT',
      'PAID',
    ]);
  });

  it('sin descargos, el temporizador cierra la etapa y el Consejo resuelve en bloque', async () => {
    await expire(processes['102'], 'defense_deadline');
    await sweep();
    await waitStatus(processes['102'], 'AWAITING_RESOLUTION');

    const { body: results } = await http()
      .post(`${API}/tenant/sanction-processes/bulk`)
      .set(bearer(council))
      .send({
        action: 'NO_DEFENSE_RESOLUTION',
        processIds: [processes['102'], processes['101']],
        ...COUNCIL_SESSION,
      })
      .expect(200);
    expect(results).toEqual([
      expect.objectContaining({ processId: processes['102'], ok: true }),
      expect.objectContaining({ processId: processes['101'], ok: false }),
    ]);
    const resolved = await waitStatus(processes['102'], 'APPEAL_WINDOW');
    expect(resolved.decisions).toEqual([
      expect.objectContaining({ stage: 'NO_DEFENSE', decision: 'IMPOSE' }),
    ]);
  });

  it('el Consejo que no responde a tiempo deja el expediente cerrado por vencimiento', async () => {
    await http()
      .post(`${publicUrl(processes['102'])}/appeal`)
      .send({ statement: 'No me llegó la citación a tiempo.' })
      .expect(201);
    await waitStatus(processes['102'], 'APPEAL_REVIEW');

    await expire(processes['102'], 'council_response_deadline');
    await sweep();
    const closed = await waitStatus(processes['102'], 'EXPIRED_TERMS');
    expect(closed.documents.map(({ kind }) => kind)).toContain(
      'CLOSURE_EXPIRED_TERMS',
    );
    await http()
      .post(`${caseUrl(processes['102'])}/decisions/appeal`)
      .set(bearer(council))
      .send({
        ...COUNCIL_SESSION,
        decision: 'GRANT_APPEAL',
        concept: 'Tarde.',
      })
      .expect(409);
  });

  it('la base de datos conserva inmutables el historial y los documentos', async () => {
    await expect(
      dataSource.query(
        `DELETE FROM "sanction_documents" WHERE "sanction_process_id" = $1`,
        [processes['101']],
      ),
    ).rejects.toThrow();
    await expect(
      dataSource.query(
        `UPDATE "sanction_case_files" SET "reason" = 'otro' WHERE "sanction_process_id" = $1`,
        [processes['101']],
      ),
    ).rejects.toThrow();
    await expect(
      dataSource.query(
        `UPDATE "sanction_case_files" SET "respondent_capacity" = 'LESSEE' WHERE "sanction_process_id" = $1`,
        [processes['101']],
      ),
    ).rejects.toThrow();
  });
});
