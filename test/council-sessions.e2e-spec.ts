import { PDFDocument } from 'pdf-lib';
import { CouncilMinutesNumbering } from '../src/modules/council-sessions/council-minutes-numbering';
import { colombiaYearOf } from '../src/utils/colombia-date';
import { PNG_BYTES, solidPng } from '../src/utils/image/image.fixtures';
import { countPdfPages } from '../src/utils/pdf';
import {
  API,
  bearer,
  COUNCILLOR,
  createPscScenario,
  OWNER,
  type PscScenario,
} from './utils/psc-scenario';

const SESSIONS = `${API}/tenant/council-sessions`;
const NUMBERING = `${SESSIONS}/numbering`;
const INVITATIONS = `${API}/council/session-invitations`;
const SIGNATURES = `${API}/council/minutes-signatures`;
const SETUP_TIMEOUT = 60_000;

describe('Sesiones del Consejo: consecutivo de actas (e2e)', () => {
  let scenario: PscScenario;
  let numbering: CouncilMinutesNumbering;
  const year = colombiaYearOf();

  beforeAll(async () => {
    scenario = await createPscScenario([]);
    numbering = scenario.app.get(CouncilMinutesNumbering);
  }, SETUP_TIMEOUT);

  afterAll(async () => {
    await scenario.app.close();
  });

  const nextNumber = (tenantId: string, forYear: number) =>
    scenario.dataSource.transaction((manager) =>
      numbering.next(manager, tenantId, forYear),
    );

  it('CA-01: sin configuración, la primera acta del año es la 001', async () => {
    const { body } = await scenario
      .http()
      .get(NUMBERING)
      .set(bearer(scenario.council))
      .expect(200);
    expect(body).toEqual({
      year,
      lastNumber: 0,
      nextNumber: 1,
      nextCode: `ACTA-CA-${year}-001`,
    });
  });

  it('el administrador consulta el consecutivo pero no lo configura', async () => {
    await scenario
      .http()
      .get(NUMBERING)
      .set(bearer(scenario.admin))
      .expect(200);
    const { body } = await scenario
      .http()
      .put(NUMBERING)
      .set(bearer(scenario.admin))
      .send({ nextNumber: 5 })
      .expect(403);
    expect(body.code).toBe('CAPABILITY_DENIED');
  });

  it('rechaza un próximo número que no sea un entero positivo', async () => {
    for (const nextNumber of [0, -3, 1.5, 'quince']) {
      await scenario
        .http()
        .put(NUMBERING)
        .set(bearer(scenario.council))
        .send({ nextNumber })
        .expect(400);
    }
  });

  it('CA-02: configurar el próximo número a 15 hace que la siguiente acta sea la 015', async () => {
    const { body } = await scenario
      .http()
      .put(NUMBERING)
      .set(bearer(scenario.council))
      .send({ nextNumber: 15 })
      .expect(200);
    expect(body).toMatchObject({
      year,
      lastNumber: 14,
      nextNumber: 15,
      nextCode: `ACTA-CA-${year}-015`,
    });

    expect(await nextNumber(scenario.tenantId, year)).toBe(15);

    const audit = await scenario.dataSource.query<{ new_values: unknown }[]>(
      `SELECT "new_values" FROM "audit_logs" WHERE "action" = 'COUNCIL_MINUTES_NUMBERING_CONFIGURED' AND "tenant_id" = $1`,
      [scenario.tenantId],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].new_values).toEqual({ year, nextNumber: 15 });
  });

  it('CA-02: configurar un número menor o igual al último asignado responde 409', async () => {
    for (const nextNumber of [15, 3]) {
      await scenario
        .http()
        .put(NUMBERING)
        .set(bearer(scenario.council))
        .send({ nextNumber })
        .expect(409);
    }
    await scenario
      .http()
      .put(NUMBERING)
      .set(bearer(scenario.council))
      .send({ nextNumber: 16 })
      .expect(200);
  });

  it('CA-03: el consecutivo se reinicia en 1 al cambiar de año', async () => {
    expect(await nextNumber(scenario.tenantId, year + 1)).toBe(1);
    expect(await nextNumber(scenario.tenantId, year + 1)).toBe(2);
    expect(await nextNumber(scenario.tenantId, year)).toBe(16);
  });

  it('asigna números distintos a solicitudes concurrentes', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 5 }, () => nextNumber(scenario.tenantId, year + 2)),
    );
    expect([...numbers].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('cada conjunto lleva su propio consecutivo', async () => {
    const { body } = await scenario
      .http()
      .get(NUMBERING)
      .set(bearer(scenario.otherAdmin))
      .expect(200);
    expect(body.nextNumber).toBe(1);
  });
});

const SECRETARY = {
  firstName: 'Luis',
  lastName: 'Pardo',
  email: 'luis@pinos.test',
};

const DAY_MS = 24 * 3_600_000;
const inDays = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();

const IN_PERSON = {
  modality: 'IN_PERSON',
  location: 'Salón comunal',
  purpose: 'Aprobar el presupuesto de 2027',
};
const VIRTUAL = {
  modality: 'VIRTUAL',
  meetingUrl: 'https://meet.example.com/consejo',
  purpose: 'Revisar las obras de la fachada',
};

type Attachment = { filename: string; content: Buffer; contentType?: string };
const icsOf = (attachments: Attachment[] | undefined, filename: string) => {
  const attachment = attachments?.find((item) => item.filename === filename);
  if (!attachment) throw new Error(`No se adjuntó ${filename}`);
  return {
    contentType: attachment.contentType,
    text: attachment.content.toString('utf8').replace(/\r\n /g, ''),
  };
};

/**
 * Completa el consejo del escenario (Marta ya es presidenta): Luis, otro
 * propietario del 102, acepta la secretaría y Ana (del 101) queda nombrada
 * como miembro; con `ownerAccepts`, Ana también acepta.
 */
async function seatCouncil(
  scenario: PscScenario,
  { ownerAccepts }: { ownerAccepts: boolean },
): Promise<void> {
  const { http, admin, email } = scenario;
  const { body: structure } = await http()
    .get(`${API}/tenant/structure`)
    .set(bearer(admin))
    .expect(200);
  const unit102 = structure.sections[0].units[1].id as string;
  await http()
    .post(`${API}/tenant/properties/${unit102}/occupants`)
    .set(bearer(admin))
    .send({ ...SECRETARY, relation: 'OWNER' })
    .expect(201);
  const appoint = async (
    propertyId: string,
    person: { firstName: string; email: string },
    role: string,
    accept: boolean,
  ) => {
    const { body: candidates } = await http()
      .get(`${API}/tenant/council/candidates?propertyId=${propertyId}`)
      .set(bearer(admin))
      .expect(200);
    const candidate = (
      candidates as { occupantId: string; name: string }[]
    ).find((item) => item.name.startsWith(person.firstName))!;
    const sent = email.sent.length;
    await http()
      .post(`${API}/tenant/council`)
      .set(bearer(admin))
      .send({ occupantId: candidate.occupantId, role })
      .expect(201);
    await email.waitForSent(sent + 1);
    if (!accept) return;
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(person.email) })
      .expect(200);
  };
  await appoint(unit102, SECRETARY, 'SECRETARIO', true);
  await appoint(scenario.unitId, OWNER, 'MIEMBRO', ownerAccepts);
}

describe('Sesiones del Consejo: creación y convocatoria (e2e)', () => {
  let scenario: PscScenario;

  beforeAll(async () => {
    scenario = await createPscScenario([]);
    // Luis (otro propietario del 102) acepta la secretaría; Ana (del 101) queda pendiente.
    await seatCouncil(scenario, { ownerAccepts: false });
  }, SETUP_TIMEOUT);

  afterAll(async () => {
    await scenario.app.close();
  });

  const create = (body: Record<string, unknown>, token = scenario.council) =>
    scenario.http().post(SESSIONS).set(bearer(token)).send(body);

  /** Crea una sesión convocada y espera los correos de la convocatoria. */
  const convene = async (convocation: Record<string, unknown> = IN_PERSON) => {
    const sent = scenario.email.sent.length;
    const { body } = await create({
      heldAt: inDays(7),
      kind: 'ORDINARY',
      convene: true,
      convocation,
    }).expect(201);
    await scenario.email.waitForSent(sent + 2);
    return body.id as string;
  };

  const detail = async (id: string, token = scenario.council): Promise<any> => {
    const { body } = await scenario
      .http()
      .get(`${SESSIONS}/${id}`)
      .set(bearer(token))
      .expect(200);
    return body;
  };

  it('CA-17: el administrador consulta las sesiones pero no las crea', async () => {
    const { body } = await create(
      { heldAt: inDays(3), kind: 'ORDINARY', convene: false },
      scenario.admin,
    ).expect(403);
    expect(body.code).toBe('CAPABILITY_DENIED');
    await scenario.http().get(SESSIONS).set(bearer(scenario.admin)).expect(200);
  });

  it('CA-13: valida el tipo de sesión y los datos de la convocatoria', async () => {
    const heldAt = inDays(5);
    const invalid = [
      { heldAt, convene: false },
      { heldAt, kind: 'ANNUAL', convene: false },
      { heldAt, kind: 'ORDINARY', convene: true },
      {
        heldAt,
        kind: 'ORDINARY',
        convene: true,
        convocation: { modality: 'VIRTUAL', purpose: 'x' },
      },
      {
        heldAt,
        kind: 'ORDINARY',
        convene: true,
        convocation: { ...VIRTUAL, meetingUrl: 'http://inseguro.test/x' },
      },
      {
        heldAt,
        kind: 'ORDINARY',
        convene: true,
        convocation: { modality: 'IN_PERSON', purpose: 'x' },
      },
      {
        heldAt,
        kind: 'ORDINARY',
        convene: true,
        convocation: { ...IN_PERSON, purpose: '   ' },
      },
    ];
    for (const body of invalid) await create(body).expect(400);
  });

  it('CA-13b: rechaza fechas pasadas y convocatorias con la hora ya pasada', async () => {
    await create({
      heldAt: inDays(-2),
      kind: 'ORDINARY',
      convene: false,
    }).expect(400);
    await create({
      heldAt: new Date(Date.now() - 60_000).toISOString(),
      kind: 'EXTRAORDINARY',
      convene: true,
      convocation: IN_PERSON,
    }).expect(400);
  });

  it('CA-16: sin convocatoria, la sesión queda en espera del acta y no envía correos', async () => {
    const sent = scenario.email.sent.length;
    const { body } = await create({
      heldAt: inDays(1),
      kind: 'EXTRAORDINARY',
      convene: false,
    }).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(scenario.email.sent.length).toBe(sent);

    const session = await detail(body.id as string);
    expect(session).toMatchObject({
      status: 'AWAITING_MINUTES',
      convened: false,
      convocation: null,
      invitees: [],
      attendance: null,
      minutesCode: null,
    });
  });

  it('lista a quiénes se enviaría la convocatoria (solo miembros activos)', async () => {
    const { body } = await scenario
      .http()
      .get(`${SESSIONS}/convocation-recipients`)
      .set(bearer(scenario.council))
      .expect(200);
    expect(
      (body as { memberName: string }[]).map(({ memberName }) => memberName),
    ).toEqual(['Luis Pardo', 'Marta Ríos']);
  });

  it('CA-14 y CA-13c: convoca solo a los miembros activos, con la invitación de calendario', async () => {
    const sent = scenario.email.sent.length;
    const id = await convene(VIRTUAL);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const messages = scenario.email.sent.slice(sent);
    expect(messages.map(({ to }) => to[0]).sort()).toEqual(
      [COUNCILLOR.email, SECRETARY.email].sort(),
    );
    expect(
      scenario.sentTo(OWNER.email).slice(-1)[0]?.subject ?? '',
    ).not.toContain('Convocatoria');

    const [message] = messages;
    expect(message.subject).toContain(
      'Convocatoria a sesión ordinaria del Consejo',
    );
    expect(message.text).toContain('https://meet.example.com/consejo');
    const ics = icsOf(message.attachments, 'convocatoria.ics');
    expect(ics.contentType).toContain('method=REQUEST');
    expect(ics.text).toContain('METHOD:REQUEST');
    expect(ics.text).toContain(`UID:council-session-${id}@zewa`);
    expect(ics.text).toContain('LOCATION:https://meet.example.com/consejo');

    const session = await detail(id);
    expect(session.status).toBe('CONVENED');
    expect(session.convocation).toMatchObject({
      modality: 'VIRTUAL',
      location: null,
      meetingUrl: VIRTUAL.meetingUrl,
      purpose: VIRTUAL.purpose,
    });
    expect(session.attendance).toEqual({
      accepted: 0,
      declined: 0,
      pending: 2,
      total: 2,
    });
  });

  it('CA-15: registra quién acepta, quién no y quién no ha respondido, con cada cambio auditado', async () => {
    const id = await convene();
    const token = scenario.email.lastTokenFor(SECRETARY.email);

    const { body: preview } = await scenario
      .http()
      .post(`${INVITATIONS}/validate`)
      .send({ token })
      .expect(200);
    expect(preview).toMatchObject({
      tenantName: 'Conjunto Los Pinos',
      memberName: 'Luis Pardo',
      kind: 'ORDINARY',
      modality: 'IN_PERSON',
      location: IN_PERSON.location,
      purpose: IN_PERSON.purpose,
      response: 'PENDING',
    });

    await scenario
      .http()
      .post(`${INVITATIONS}/respond`)
      .send({ token, response: 'ACCEPTED' })
      .expect(200);
    await scenario
      .http()
      .post(`${INVITATIONS}/respond`)
      .send({ token, response: 'DECLINED', comment: 'Estaré de viaje.' })
      .expect(200);
    await scenario
      .http()
      .post(`${INVITATIONS}/respond`)
      .send({ token, response: 'MAYBE' })
      .expect(400);

    let session = await detail(id);
    expect(session.myInvitee).toMatchObject({
      memberName: 'Marta Ríos',
      response: 'PENDING',
    });
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/my-response`)
      .set(bearer(scenario.council))
      .send({ response: 'ACCEPTED' })
      .expect(200);

    session = await detail(id, scenario.admin);
    expect(session.myInvitee).toBeNull();
    const byName = Object.fromEntries(
      (session.invitees as { memberName: string }[]).map((invitee) => [
        invitee.memberName,
        invitee,
      ]),
    );
    expect(byName['Luis Pardo']).toMatchObject({
      response: 'DECLINED',
      comment: 'Estaré de viaje.',
    });
    expect(byName['Marta Ríos']).toMatchObject({ response: 'ACCEPTED' });
    expect(session.attendance).toEqual({
      accepted: 1,
      declined: 1,
      pending: 0,
      total: 2,
    });

    const answers = await scenario.dataSource.query<
      {
        previous_values: { response: string };
        new_values: { response: string };
      }[]
    >(
      `SELECT "previous_values", "new_values" FROM "audit_logs" WHERE "action" = 'COUNCIL_SESSION_INVITATION_ANSWERED' AND "entity_id" = $1 ORDER BY "created_at"`,
      [id],
    );
    expect(
      answers.map(({ previous_values, new_values }) => [
        previous_values.response,
        new_values.response,
      ]),
    ).toEqual([
      ['PENDING', 'ACCEPTED'],
      ['ACCEPTED', 'DECLINED'],
      ['PENDING', 'ACCEPTED'],
    ]);
    expect(
      (session.history as { action: string }[]).map(({ action }) => action),
    ).toEqual(
      expect.arrayContaining([
        'COUNCIL_SESSION_CREATED',
        'COUNCIL_SESSION_CONVENED',
        'COUNCIL_SESSION_INVITATION_ANSWERED',
      ]),
    );
  });

  it('el reenvío invalida el enlace anterior y solo aplica a quien no ha respondido', async () => {
    const id = await convene();
    const oldToken = scenario.email.lastTokenFor(SECRETARY.email);
    const session = await detail(id);
    const luis = (
      session.invitees as { id: string; memberName: string }[]
    ).find(({ memberName }) => memberName === 'Luis Pardo')!;

    const sent = scenario.email.sent.length;
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/invitees/${luis.id}/resend`)
      .set(bearer(scenario.council))
      .expect(204);
    await scenario.email.waitForSent(sent + 1);
    const newToken = scenario.email.lastTokenFor(SECRETARY.email);
    expect(newToken).not.toBe(oldToken);

    await scenario
      .http()
      .post(`${INVITATIONS}/validate`)
      .send({ token: oldToken })
      .expect(400);
    await scenario
      .http()
      .post(`${INVITATIONS}/respond`)
      .send({ token: newToken, response: 'ACCEPTED' })
      .expect(200);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/invitees/${luis.id}/resend`)
      .set(bearer(scenario.council))
      .expect(409);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/invitees/${luis.id}/resend`)
      .set(bearer(scenario.admin))
      .expect(403);
  });

  it('CA-13c: la cancelación avisa a los convocados y retira el mismo evento del calendario', async () => {
    const id = await convene();
    const token = scenario.email.lastTokenFor(SECRETARY.email);

    const { body: denied } = await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.admin))
      .send({ reason: 'No hay quórum.' })
      .expect(403);
    expect(denied.code).toBe('CAPABILITY_DENIED');
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.council))
      .send({})
      .expect(400);

    const sent = scenario.email.sent.length;
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.council))
      .send({ reason: 'No hay quórum.' })
      .expect(204);
    await scenario.email.waitForSent(sent + 2);
    const cancellation = scenario.email.sent
      .slice(sent)
      .find(({ to }) => to.includes(SECRETARY.email))!;
    expect(cancellation.text).toContain('No hay quórum.');
    const ics = icsOf(cancellation.attachments, 'cancelacion.ics');
    expect(ics.text).toContain('METHOD:CANCEL');
    expect(ics.text).toContain('STATUS:CANCELLED');
    expect(ics.text).toContain(`UID:council-session-${id}@zewa`);

    const session = await detail(id);
    expect(session).toMatchObject({
      status: 'CANCELLED',
      cancellationReason: 'No hay quórum.',
      attendanceOpen: false,
    });
    await scenario
      .http()
      .post(`${INVITATIONS}/validate`)
      .send({ token })
      .expect(400);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/my-response`)
      .set(bearer(scenario.council))
      .send({ response: 'ACCEPTED' })
      .expect(409);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.council))
      .send({ reason: 'Otra vez.' })
      .expect(409);
  });

  it('lista las sesiones con filtros y aísla los conjuntos', async () => {
    const { body } = await scenario
      .http()
      .get(`${SESSIONS}?status=CANCELLED`)
      .set(bearer(scenario.admin))
      .expect(200);
    expect(body.total).toBe(1);
    expect(body.items[0]).toMatchObject({
      status: 'CANCELLED',
      convened: true,
    });

    const { body: all } = await scenario
      .http()
      .get(SESSIONS)
      .set(bearer(scenario.council))
      .expect(200);
    const anyId = all.items[0].id as string;
    await scenario
      .http()
      .get(`${SESSIONS}/${anyId}`)
      .set(bearer(scenario.otherAdmin))
      .expect(404);
    const { body: others } = await scenario
      .http()
      .get(SESSIONS)
      .set(bearer(scenario.otherAdmin))
      .expect(200);
    expect(others.total).toBe(0);
  });
});

describe('Sesiones del Consejo: carga del acta (e2e)', () => {
  let scenario: PscScenario;
  const year = colombiaYearOf();
  const code = (number: number) =>
    `ACTA-CA-${year}-${String(number).padStart(3, '0')}`;

  beforeAll(async () => {
    scenario = await createPscScenario([]);
  }, SETUP_TIMEOUT);

  afterAll(async () => {
    await scenario.app.close();
  });

  const minutesPdf = async (pages = 2) => {
    const document = await PDFDocument.create();
    for (let index = 0; index < pages; index += 1) document.addPage();
    return Buffer.from(await document.save());
  };

  /** Sesión sin convocatoria, ya celebrada (se mueve su hora al pasado por BD). */
  const heldSession = async () => {
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({ heldAt: inDays(2), kind: 'ORDINARY', convene: false })
      .expect(201);
    await markHeld(body.id as string);
    return body.id as string;
  };

  const markHeld = (id: string) =>
    scenario.dataSource.query(
      `UPDATE council_sessions SET held_at = now() - interval '1 hour' WHERE id = $1`,
      [id],
    );

  const reserve = (
    id: string,
    file: { fileName: string; contentType?: string; sizeBytes: number },
    token = scenario.council,
  ) =>
    scenario
      .http()
      .post(`${SESSIONS}/${id}/minutes`)
      .set(bearer(token))
      .send(file);

  /** Reserva, sube el archivo al storage falso y confirma con el estado esperado. */
  const upload = async (
    id: string,
    body: Buffer,
    status: number,
    fileName = 'acta.pdf',
  ) => {
    const { body: target } = await reserve(id, {
      fileName,
      contentType: 'application/pdf',
      sizeBytes: body.length,
    }).expect(201);
    scenario.storage.putDirect(
      target.uploadUrl as string,
      body,
      'application/pdf',
    );
    return scenario
      .http()
      .post(`${SESSIONS}/${id}/minutes/confirm`)
      .set(bearer(scenario.council))
      .expect(status);
  };

  const actionsOf = (session: any): string[] =>
    (session.history as { action: string }[]).map(({ action }) => action);

  const detail = async (id: string): Promise<any> => {
    const { body } = await scenario
      .http()
      .get(`${SESSIONS}/${id}`)
      .set(bearer(scenario.admin))
      .expect(200);
    return body;
  };

  it('solo el Consejo carga el acta, y después de celebrada la sesión', async () => {
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({ heldAt: inDays(2), kind: 'ORDINARY', convene: false })
      .expect(201);
    const id = body.id as string;
    const file = { fileName: 'acta.pdf', sizeBytes: 100 };

    const { body: denied } = await reserve(id, file, scenario.admin).expect(
      403,
    );
    expect(denied.code).toBe('CAPABILITY_DENIED');
    await reserve(id, file).expect(409);
    expect((await detail(id)).canUploadMinutes).toBe(false);

    await markHeld(id);
    expect((await detail(id)).canUploadMinutes).toBe(true);
    await reserve(id, { fileName: 'acta.docx', sizeBytes: 100 }).expect(400);
    await reserve(id, {
      fileName: 'acta.pdf',
      sizeBytes: 21 * 1024 * 1024,
    }).expect(400);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/minutes/confirm`)
      .set(bearer(scenario.council))
      .expect(409);
  });

  it('CA-18: un archivo que no es PDF o dañado se rechaza sin consumir número', async () => {
    const id = await heldSession();

    await upload(id, Buffer.from('no soy un PDF'), 400);
    await upload(id, Buffer.from('%PDF-1.7 dañado'), 400);
    const after = await detail(id);
    expect(after).toMatchObject({ status: 'AWAITING_MINUTES', minutes: null });
    const pending = await scenario.dataSource.query(
      `SELECT 1 FROM council_minutes_uploads WHERE session_id = $1`,
      [id],
    );
    expect(pending).toHaveLength(0);

    const pdf = await minutesPdf();
    const { body } = await upload(id, pdf, 200);
    expect(body).toEqual({ minutesCode: code(1) });

    const loaded = await detail(id);
    expect(loaded).toMatchObject({
      status: 'MINUTES_LOADED',
      minutesCode: code(1),
      canUploadMinutes: true,
      minutes: {
        code: code(1),
        fileName: 'acta.pdf',
        sizeBytes: pdf.length,
        uploadedByName: expect.any(String),
      },
    });
    expect(loaded.minutes.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded.minutes.url).toEqual(expect.any(String));
    expect(actionsOf(loaded)).toContain('COUNCIL_MINUTES_UPLOADED');
  });

  it('CA-19: dos actas cargadas a la vez obtienen números distintos y consecutivos', async () => {
    const [first, second] = await Promise.all([heldSession(), heldSession()]);
    const pdf = await minutesPdf();
    const confirms = await Promise.all([
      upload(first, pdf, 200),
      upload(second, pdf, 200),
    ]);
    const codes = confirms.map(({ body }) => body.minutesCode as string);
    expect([...codes].sort()).toEqual([code(2), code(3)]);
  });

  it('CA-20: reemplazar el acta conserva el número y borra el archivo anterior', async () => {
    const id = await heldSession();
    await upload(id, await minutesPdf(1), 200, 'borrador.pdf');
    const [{ minutes_key: firstKey }] = await scenario.dataSource.query<
      { minutes_key: string }[]
    >(`SELECT minutes_key FROM council_sessions WHERE id = $1`, [id]);
    const original = (await detail(id)).minutes;

    const { body } = await upload(
      id,
      await minutesPdf(3),
      200,
      'acta-final.pdf',
    );
    expect(body.minutesCode).toBe(original.code);

    const replaced = await detail(id);
    expect(replaced.minutes).toMatchObject({
      code: original.code,
      fileName: 'acta-final.pdf',
    });
    expect(replaced.minutes.sha256).not.toBe(original.sha256);
    expect(scenario.storage.objects.has(firstKey)).toBe(false);
    expect(actionsOf(replaced)).toContain('COUNCIL_MINUTES_REPLACED');
    const [audit] = await scenario.dataSource.query<
      { new_values: Record<string, unknown> }[]
    >(
      `SELECT new_values FROM audit_logs WHERE entity_id = $1 AND action = 'COUNCIL_MINUTES_REPLACED'`,
      [id],
    );
    expect(audit.new_values).toMatchObject({
      minutesCode: original.code,
      fileName: 'acta-final.pdf',
    });
    expect(JSON.stringify(audit.new_values)).not.toContain(firstKey);
  });

  it('cargar el acta de una sesión convocada cierra las respuestas de asistencia', async () => {
    const sent = scenario.email.sent.length;
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({
        heldAt: inDays(2),
        kind: 'EXTRAORDINARY',
        convene: true,
        convocation: IN_PERSON,
      })
      .expect(201);
    const id = body.id as string;
    await scenario.email.waitForSent(sent + 1);
    const token = scenario.email.lastTokenFor(COUNCILLOR.email);
    await markHeld(id);

    await upload(id, await minutesPdf(), 200);
    expect((await detail(id)).status).toBe('MINUTES_LOADED');
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/my-response`)
      .set(bearer(scenario.council))
      .send({ response: 'ACCEPTED' })
      .expect(409);
    await scenario
      .http()
      .post(`${INVITATIONS}/respond`)
      .send({ token, response: 'ACCEPTED' })
      .expect(400);
  });

  it('una sesión cancelada no recibe el acta', async () => {
    const sent = scenario.email.sent.length;
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({
        heldAt: inDays(2),
        kind: 'ORDINARY',
        convene: true,
        convocation: VIRTUAL,
      })
      .expect(201);
    const id = body.id as string;
    await scenario.email.waitForSent(sent + 1);
    // Una sesión cancelada es inmutable (trigger): se mueve su hora antes de cancelarla.
    await markHeld(id);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.council))
      .send({ reason: 'Falta de quórum previsto' })
      .expect(204);
    await reserve(id, { fileName: 'acta.pdf', sizeBytes: 100 }).expect(409);
  });
});

describe('Sesiones del Consejo: firmas del acta (e2e)', () => {
  let scenario: PscScenario;
  /** `councilMemberId` por correo: Marta (presidenta), Luis (secretario) y Ana (miembro). */
  const memberIds = new Map<string, string>();
  const USER_AGENT = 'ZEWA-e2e/1.0';

  beforeAll(async () => {
    scenario = await createPscScenario([]);
    await seatCouncil(scenario, { ownerAccepts: true });
    const { body } = await scenario
      .http()
      .get(`${SESSIONS}/convocation-recipients`)
      .set(bearer(scenario.council))
      .expect(200);
    for (const person of [COUNCILLOR, SECRETARY, OWNER]) {
      const member = (
        body as { councilMemberId: string; memberName: string }[]
      ).find(({ memberName }) => memberName.startsWith(person.firstName))!;
      memberIds.set(person.email, member.councilMemberId);
    }
  }, SETUP_TIMEOUT);

  afterAll(async () => {
    await scenario.app.close();
  });

  const minutesPdf = async () => {
    const document = await PDFDocument.create();
    document.addPage();
    return Buffer.from(await document.save());
  };

  /** Sesión sin convocatoria, ya celebrada y con el acta cargada (`MINUTES_LOADED`). */
  const loadedSession = async (): Promise<string> => {
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({ heldAt: inDays(2), kind: 'ORDINARY', convene: false })
      .expect(201);
    const id = body.id as string;
    await scenario.dataSource.query(
      `UPDATE council_sessions SET held_at = now() - interval '1 hour' WHERE id = $1`,
      [id],
    );
    const pdf = await minutesPdf();
    const { body: target } = await scenario
      .http()
      .post(`${SESSIONS}/${id}/minutes`)
      .set(bearer(scenario.council))
      .send({
        fileName: 'acta.pdf',
        contentType: 'application/pdf',
        sizeBytes: pdf.length,
      })
      .expect(201);
    scenario.storage.putDirect(
      target.uploadUrl as string,
      pdf,
      'application/pdf',
    );
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/minutes/confirm`)
      .set(bearer(scenario.council))
      .expect(200);
    return id;
  };

  const signer = (email: string, sessionRole: string) => ({
    councilMemberId: memberIds.get(email)!,
    sessionRole,
  });

  const requestSignatures = (
    id: string,
    signers: unknown[],
    token = scenario.council,
  ) =>
    scenario
      .http()
      .post(`${SESSIONS}/${id}/signature-requests`)
      .set(bearer(token))
      .send({ signers });

  /** Enlace del último correo de solicitud de firma enviado a la persona. */
  const signatureTokenFor = (email: string): string => {
    const message = [...scenario.email.sent]
      .reverse()
      .find(
        ({ to, text }) => to.includes(email) && text.includes('/consejo/firma'),
      );
    const token = message?.text.match(/firma\?token=([\w-]+)/)?.[1];
    if (!token) throw new Error(`No hay solicitud de firma para ${email}`);
    return token;
  };

  const answer = (body: Record<string, unknown>) =>
    scenario
      .http()
      .post(`${SIGNATURES}/answer`)
      .set('User-Agent', USER_AGENT)
      .send(body);

  const detail = async (id: string): Promise<any> => {
    const { body } = await scenario
      .http()
      .get(`${SESSIONS}/${id}`)
      .set(bearer(scenario.council))
      .expect(200);
    return body;
  };

  const signerRow = async (id: string, email: string) => {
    const [row] = await scenario.dataSource.query(
      `SELECT * FROM council_session_signers WHERE session_id = $1 AND council_member_id = $2`,
      [id, memberIds.get(email)],
    );
    return row as Record<string, any>;
  };

  it('CA-21: lista los candidatos y valida firmantes y roles; el administrador no envía a firma', async () => {
    const id = await loadedSession();

    const { body: candidates } = await scenario
      .http()
      .get(`${SESSIONS}/${id}/signature-candidates`)
      .set(bearer(scenario.admin))
      .expect(200);
    expect(candidates).toHaveLength(3);
    const marta = (candidates as { councilMemberId: string }[]).find(
      (item) => item.councilMemberId === memberIds.get(COUNCILLOR.email),
    );
    expect(marta).toMatchObject({
      suggestedSessionRole: 'PRESIDENTE',
      preselected: true,
      attendance: null,
      hasActiveAccount: true,
      hasSignature: false,
    });

    const valid = [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(SECRETARY.email, 'SECRETARIO'),
    ];
    const { body: denied } = await requestSignatures(
      id,
      valid,
      scenario.admin,
    ).expect(403);
    expect(denied.code).toBe('CAPABILITY_DENIED');

    await requestSignatures(id, [valid[0]]).expect(400);
    await requestSignatures(id, [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(SECRETARY.email, 'CONSEJERO'),
    ]).expect(400);
    await requestSignatures(id, [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(SECRETARY.email, 'PRESIDENTE'),
      signer(OWNER.email, 'SECRETARIO'),
    ]).expect(400);
    await requestSignatures(id, [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(COUNCILLOR.email, 'SECRETARIO'),
    ]).expect(400);
    await requestSignatures(id, [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      {
        councilMemberId: '00000000-0000-4000-8000-000000000000',
        sessionRole: 'SECRETARIO',
      },
    ]).expect(400);
    expect((await detail(id)).status).toBe('MINUTES_LOADED');
  });

  it('solo se envía a firma un acta cargada', async () => {
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({ heldAt: inDays(2), kind: 'ORDINARY', convene: false })
      .expect(201);
    await requestSignatures(body.id as string, [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(SECRETARY.email, 'SECRETARIO'),
    ]).expect(409);
  });

  it('CA-21, CA-22, CA-24 y CA-24b: envío parcial con roles de sesión, enlace de un solo uso y evidencia', async () => {
    const id = await loadedSession();
    const sent = scenario.email.sent.length;
    // Marta no asistió: firman Luis como Presidente y Ana como Secretaria (no son sus cargos).
    await requestSignatures(id, [
      signer(SECRETARY.email, 'PRESIDENTE'),
      signer(OWNER.email, 'SECRETARIO'),
    ]).expect(204);
    await scenario.email.waitForSent(sent + 2);

    const requests = scenario.email.sent
      .slice(sent)
      .filter(({ text }) => text.includes('/consejo/firma'));
    expect(requests.flatMap(({ to }) => to).sort()).toEqual(
      [OWNER.email, SECRETARY.email].sort(),
    );
    for (const message of requests) {
      expect(message.attachments).toEqual([
        expect.objectContaining({
          filename: 'acta.pdf',
          contentType: 'application/pdf',
        }),
      ]);
    }

    const session = await detail(id);
    expect(session.status).toBe('COLLECTING_SIGNATURES');
    expect(session.canRequestSignatures).toBe(false);
    expect(session.signatures).toEqual({
      signed: 0,
      notSigned: 0,
      pending: 2,
      total: 2,
    });
    expect(session.signers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberEmail: SECRETARY.email,
          sessionRole: 'PRESIDENTE',
          answer: 'PENDING',
        }),
      ]),
    );

    const token = signatureTokenFor(OWNER.email);
    const { body: preview } = await scenario
      .http()
      .post(`${SIGNATURES}/validate`)
      .send({ token })
      .expect(200);
    expect(preview).toMatchObject({
      sessionRole: 'SECRETARIO',
      minutesCode: session.minutesCode,
      answer: 'PENDING',
      hasSignature: false,
      signaturePreviewUrl: null,
    });
    expect(preview.minutesUrl).toBeTruthy();

    // CA-24b: sin imagen de firma también se firma.
    const { body: answered } = await answer({ token, answer: 'SIGNED' }).expect(
      200,
    );
    expect(answered.answer).toBe('SIGNED');
    await answer({ token, answer: 'SIGNED' }).expect(409);
    await answer({
      token,
      answer: 'NOT_SIGNED',
      comment: 'Cambio de opinión',
    }).expect(409);
    const { body: again } = await scenario
      .http()
      .post(`${SIGNATURES}/validate`)
      .send({ token })
      .expect(200);
    expect(again.answer).toBe('SIGNED');

    // CA-24: evidencia en la BD y en la auditoría.
    const row = await signerRow(id, OWNER.email);
    expect(row).toMatchObject({
      answer: 'SIGNED',
      user_agent: USER_AGENT,
      minutes_sha256: session.minutes.sha256,
      signature_image_key: null,
    });
    expect(row.ip_address).toBeTruthy();
    expect(row.answered_at).toBeTruthy();
    const [log] = await scenario.dataSource.query(
      `SELECT new_values FROM audit_logs WHERE entity_id = $1 AND action = 'COUNCIL_MINUTES_SIGNED'`,
      [id],
    );
    expect(log.new_values).toMatchObject({
      memberName: expect.stringContaining(OWNER.firstName),
      userAgent: USER_AGENT,
      minutesSha256: session.minutes.sha256,
    });
    expect(log.new_values.ipAddress).toBeTruthy();
  });

  it('CA-23: el acta y los firmantes no cambian después de enviar a firma', async () => {
    const id = await loadedSession();
    const signers = [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(SECRETARY.email, 'SECRETARIO'),
    ];
    await requestSignatures(id, signers).expect(204);

    await requestSignatures(id, signers).expect(409);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/minutes`)
      .set(bearer(scenario.council))
      .send({ fileName: 'otra.pdf', sizeBytes: 100 })
      .expect(409);

    const query = (sql: string) => scenario.dataSource.query(sql, [id]);
    await expect(
      query(
        `UPDATE council_sessions SET minutes_sha256 = repeat('0', 64) WHERE id = $1`,
      ),
    ).rejects.toThrow(/El acta enviada a firma no se modifica/);
    await expect(
      query(`DELETE FROM council_sessions WHERE id = $1`),
    ).rejects.toThrow(/no se eliminan/);
    await expect(
      query(`DELETE FROM council_session_signers WHERE session_id = $1`),
    ).rejects.toThrow(/no se eliminan/);
    await expect(
      query(
        `UPDATE council_session_signers SET session_role = 'CONSEJERO' WHERE session_id = $1 AND session_role = 'SECRETARIO'`,
      ),
    ).rejects.toThrow(/no se modifica/);
    await expect(
      scenario.dataSource.query(
        `INSERT INTO council_session_signers (tenant_id, session_id, council_member_id, member_name, member_email, session_role) SELECT tenant_id, id, $2, 'X', 'x@pinos.test', 'CONSEJERO' FROM council_sessions WHERE id = $1`,
        [id, memberIds.get(OWNER.email)],
      ),
    ).rejects.toThrow(/Solo se agregan firmantes/);

    await answer({
      token: signatureTokenFor(SECRETARY.email),
      answer: 'SIGNED',
    }).expect(200);
    await expect(
      query(
        `UPDATE council_session_signers SET comment = 'otro' WHERE session_id = $1 AND answer = 'SIGNED'`,
      ),
    ).rejects.toThrow(/La respuesta de un firmante del acta no se modifica/);
  });

  it('reenvío del enlace y «No firmo» con comentario obligatorio y aviso a quien creó la sesión', async () => {
    const id = await loadedSession();
    const before = scenario.email.sent.length;
    await requestSignatures(id, [
      signer(COUNCILLOR.email, 'SECRETARIO'),
      signer(SECRETARY.email, 'PRESIDENTE'),
    ]).expect(204);
    await scenario.email.waitForSent(before + 2);
    const firstToken = signatureTokenFor(SECRETARY.email);
    const luis = (
      (await detail(id)).signers as { id: string; memberEmail: string }[]
    ).find((item) => item.memberEmail === SECRETARY.email)!;

    const resent = scenario.email.sent.length;
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/signers/${luis.id}/resend`)
      .set(bearer(scenario.admin))
      .expect(403);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/signers/${luis.id}/resend`)
      .set(bearer(scenario.council))
      .expect(204);
    await scenario.email.waitForSent(resent + 1);
    const token = signatureTokenFor(SECRETARY.email);
    expect(token).not.toBe(firstToken);
    await scenario
      .http()
      .post(`${SIGNATURES}/validate`)
      .send({ token: firstToken })
      .expect(400);

    await answer({ token, answer: 'NOT_SIGNED' }).expect(400);
    const answeredAt = scenario.email.sent.length;
    await answer({
      token,
      answer: 'NOT_SIGNED',
      comment: 'El acta omite la votación del presupuesto.',
    }).expect(200);
    await scenario.email.waitForSent(answeredAt + 2);
    const notices = scenario.email.sent.slice(answeredAt);
    expect(
      notices.find(({ to }) => to.includes(SECRETARY.email))?.subject,
    ).toContain('Constancia');
    const declined = notices.find(({ to }) => to.includes(COUNCILLOR.email));
    expect(declined?.subject).toContain('no firmó el acta');
    expect(declined?.text).toContain(
      'El acta omite la votación del presupuesto.',
    );

    await scenario
      .http()
      .post(`${SESSIONS}/${id}/signers/${luis.id}/resend`)
      .set(bearer(scenario.council))
      .expect(409);
    const session = await detail(id);
    expect(session.status).toBe('COLLECTING_SIGNATURES');
    expect(session.signedMinutes).toBeNull();
    expect(session.signatures).toMatchObject({ notSigned: 1, pending: 1 });
  });

  it('CA-24b: el consejero firma desde su sesión con su imagen; cambiarla después no altera la copia', async () => {
    await scenario
      .http()
      .put(`${API}/tenant/me/signature`)
      .set(bearer(scenario.council))
      .attach('file', PNG_BYTES, {
        filename: 'firma.png',
        contentType: 'image/png',
      })
      .expect(200);
    const id = await loadedSession();
    await requestSignatures(id, [
      signer(COUNCILLOR.email, 'PRESIDENTE'),
      signer(SECRETARY.email, 'SECRETARIO'),
    ]).expect(204);

    await scenario
      .http()
      .post(`${SESSIONS}/${id}/my-signature`)
      .set(bearer(scenario.admin))
      .send({ answer: 'SIGNED' })
      .expect(403);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/my-signature`)
      .set(bearer(scenario.council))
      .send({ answer: 'SIGNED' })
      .expect(200);
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/my-signature`)
      .set(bearer(scenario.council))
      .send({ answer: 'SIGNED' })
      .expect(409);

    const row = await signerRow(id, COUNCILLOR.email);
    const copyKey = row.signature_image_key as string;
    expect(copyKey).toContain('/council-sessions/');
    expect(scenario.storage.objects.get(copyKey)?.body).toEqual(PNG_BYTES);

    // Reemplazar la firma del perfil borra la imagen anterior, no la copia del acta.
    await scenario
      .http()
      .put(`${API}/tenant/me/signature`)
      .set(bearer(scenario.council))
      .attach('file', PNG_BYTES, {
        filename: 'firma-nueva.png',
        contentType: 'image/png',
      })
      .expect(200);
    expect(scenario.storage.objects.has(copyKey)).toBe(true);

    const session = await detail(id);
    expect(session.mySigner).toMatchObject({
      answer: 'SIGNED',
      withSignatureImage: true,
    });
    expect(session.signatures).toMatchObject({ signed: 1, pending: 1 });
  });

  describe('cierre con el acta firmada (P7)', () => {
    const COUNCIL_MAILBOX = 'consejo@pinos.test';

    beforeAll(async () => {
      await scenario
        .http()
        .put(`${API}/tenant/council/settings`)
        .set(bearer(scenario.admin))
        .send({ notificationEmail: COUNCIL_MAILBOX })
        .expect(200);
      await scenario
        .http()
        .put(`${API}/tenant/me/signature`)
        .set(bearer(scenario.council))
        .attach('file', solidPng(120, 40), {
          filename: 'firma.png',
          contentType: 'image/png',
        })
        .expect(200);
    });

    /** Sesión enviada a firma a Marta (Presidente, firma desde su sesión) y Luis (Secretario, por el enlace). */
    const collectingSession = async (): Promise<string> => {
      const id = await loadedSession();
      const sent = scenario.email.sent.length;
      await requestSignatures(id, [
        signer(COUNCILLOR.email, 'PRESIDENTE'),
        signer(SECRETARY.email, 'SECRETARIO'),
      ]).expect(204);
      await scenario.email.waitForSent(sent + 2);
      return id;
    };

    const signAsCouncillor = (id: string) =>
      scenario
        .http()
        .post(`${SESSIONS}/${id}/my-signature`)
        .set(bearer(scenario.council))
        .send({ answer: 'SIGNED', comment: 'Aprobada' })
        .expect(200);

    it('CA-25 y CA-26: la última respuesta cierra la sesión aunque alguien no firme y envía el acta firmada', async () => {
      const id = await collectingSession();
      await signAsCouncillor(id);
      expect((await detail(id)).status).toBe('COLLECTING_SIGNATURES');

      const before = scenario.email.sent.length;
      await answer({
        token: signatureTokenFor(SECRETARY.email),
        answer: 'NOT_SIGNED',
        comment: 'No estuve de acuerdo con el punto 3.',
      }).expect(200);

      const session = await detail(id);
      expect(session.status).toBe('CLOSED');
      expect(session.closedAt).toBeTruthy();
      expect(session.canRequestSignatures).toBe(false);
      expect(session.signedMinutes).toMatchObject({
        fileName: `${session.minutesCode}-firmada.pdf`,
      });
      expect(session.signedMinutes.url).toBeTruthy();
      expect(session.minutes.url).toBeTruthy();

      const [row] = await scenario.dataSource.query(
        `SELECT signed_minutes_key, signed_minutes_sha256, signed_minutes_size_bytes FROM council_sessions WHERE id = $1`,
        [id],
      );
      const signed = scenario.storage.objects.get(
        row.signed_minutes_key as string,
      )!;
      expect(Number(row.signed_minutes_size_bytes)).toBe(signed.body.length);
      expect(
        await countPdfPages({ fileName: 'firmada.pdf', content: signed.body }),
      ).toBe(2);

      const [log] = await scenario.dataSource.query(
        `SELECT new_values FROM audit_logs WHERE entity_id = $1 AND action = 'COUNCIL_SESSION_CLOSED'`,
        [id],
      );
      expect(log.new_values).toMatchObject({
        status: 'CLOSED',
        signed: 1,
        notSigned: 1,
        signedMinutesSha256: row.signed_minutes_sha256,
      });
      expect(JSON.stringify(log.new_values)).not.toContain(
        row.signed_minutes_key,
      );

      // Constancia, aviso de «no firmó» y el acta firmada a los dos firmantes y al buzón.
      await scenario.email.waitForSent(before + 5);
      const closing = scenario.email.sent
        .slice(before)
        .filter(({ subject }) => subject.includes('firmada'));
      expect(closing.flatMap(({ to }) => to).sort()).toEqual(
        [COUNCILLOR.email, SECRETARY.email, COUNCIL_MAILBOX].sort(),
      );
      for (const message of closing) {
        expect(message.attachments).toEqual([
          expect.objectContaining({
            filename: `${session.minutesCode}-firmada.pdf`,
            contentType: 'application/pdf',
          }),
        ]);
      }
    });

    it('CA-27: la sesión cerrada es inmutable y cambiar la firma del perfil no altera el acta firmada', async () => {
      const id = await collectingSession();
      await signAsCouncillor(id);
      await answer({
        token: signatureTokenFor(SECRETARY.email),
        answer: 'SIGNED',
      }).expect(200);
      const [before] = await scenario.dataSource.query(
        `SELECT signed_minutes_key, signed_minutes_sha256 FROM council_sessions WHERE id = $1`,
        [id],
      );
      const content = scenario.storage.objects.get(
        before.signed_minutes_key as string,
      )!.body;

      await scenario
        .http()
        .put(`${API}/tenant/me/signature`)
        .set(bearer(scenario.council))
        .attach('file', solidPng(60, 20), {
          filename: 'firma-nueva.png',
          contentType: 'image/png',
        })
        .expect(200);
      expect(
        scenario.storage.objects.get(before.signed_minutes_key as string)!.body,
      ).toEqual(content);

      const query = (sql: string) => scenario.dataSource.query(sql, [id]);
      await expect(
        query(
          `UPDATE council_sessions SET signed_minutes_sha256 = repeat('0', 64) WHERE id = $1`,
        ),
      ).rejects.toThrow(/cerrada o cancelada no se modifica/);
      await expect(
        query(`DELETE FROM council_sessions WHERE id = $1`),
      ).rejects.toThrow(/no se eliminan/);
      await scenario
        .http()
        .post(`${SESSIONS}/${id}/minutes`)
        .set(bearer(scenario.council))
        .send({ fileName: 'otra.pdf', sizeBytes: 100 })
        .expect(409);
    });

    it('CA-28: si falla la subida del acta firmada, la respuesta no se registra y el enlace sigue sirviendo', async () => {
      const id = await collectingSession();
      await signAsCouncillor(id);
      const token = signatureTokenFor(SECRETARY.email);

      scenario.storage.failNextPut((key) => key.endsWith('-firmada.pdf'));
      const { body } = await answer({ token, answer: 'SIGNED' }).expect(503);
      expect(body.message).toContain('intenta de nuevo');

      const session = await detail(id);
      expect(session.status).toBe('COLLECTING_SIGNATURES');
      expect(session.signatures).toMatchObject({ signed: 1, pending: 1 });
      expect((await signerRow(id, SECRETARY.email)).answer).toBe('PENDING');
      const orphanCopies = [...scenario.storage.objects.keys()].filter((key) =>
        key.endsWith('-firmada.pdf'),
      ).length;

      await answer({ token, answer: 'SIGNED' }).expect(200);
      expect((await detail(id)).status).toBe('CLOSED');
      expect(
        [...scenario.storage.objects.keys()].filter((key) =>
          key.endsWith('-firmada.pdf'),
        ).length,
      ).toBe(orphanCopies + 1);
    });

    it('cierra aunque la imagen de firma copiada esté dañada (queda solo el texto)', async () => {
      await scenario
        .http()
        .put(`${API}/tenant/me/signature`)
        .set(bearer(scenario.council))
        .attach('file', PNG_BYTES, {
          filename: 'firma-danada.png',
          contentType: 'image/png',
        })
        .expect(200);
      const id = await collectingSession();
      await signAsCouncillor(id);
      await answer({
        token: signatureTokenFor(SECRETARY.email),
        answer: 'SIGNED',
      }).expect(200);
      expect((await detail(id)).status).toBe('CLOSED');
    });
  });

  it('los convocados no se borran y su respuesta no cambia después de la convocatoria', async () => {
    const { body } = await scenario
      .http()
      .post(SESSIONS)
      .set(bearer(scenario.council))
      .send({
        heldAt: inDays(3),
        kind: 'ORDINARY',
        convene: true,
        convocation: {
          modality: 'IN_PERSON',
          location: 'Salón comunal',
          purpose: 'Presupuesto',
        },
      })
      .expect(201);
    const id = body.id as string;
    const query = (sql: string) => scenario.dataSource.query(sql, [id]);
    await expect(
      query(`DELETE FROM council_session_invitees WHERE session_id = $1`),
    ).rejects.toThrow(/no se eliminan/);
    await expect(
      query(
        `UPDATE council_session_invitees SET member_email = 'x@pinos.test' WHERE session_id = $1`,
      ),
    ).rejects.toThrow(/identificación de un convocado/);

    await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.council))
      .send({ reason: 'Se aplaza' })
      .expect(204);
    await expect(
      query(
        `UPDATE council_session_invitees SET response = 'ACCEPTED' WHERE session_id = $1`,
      ),
    ).rejects.toThrow(/ya no se modifica/);
  });
});
