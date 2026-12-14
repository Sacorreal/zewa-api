import { PDFDocument } from 'pdf-lib';
import { CouncilMinutesNumbering } from '../src/modules/council-sessions/council-minutes-numbering';
import { colombiaYearOf } from '../src/utils/colombia-date';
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

describe('Sesiones del Consejo: creación y convocatoria (e2e)', () => {
  let scenario: PscScenario;

  beforeAll(async () => {
    scenario = await createPscScenario([]);
    const { http, admin, email } = scenario;

    // Luis (otro propietario del 102) acepta la secretaría; Ana (del 101) queda pendiente.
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
    const appoint = async (propertyId: string, name: string, role: string) => {
      const { body: candidates } = await http()
        .get(`${API}/tenant/council/candidates?propertyId=${propertyId}`)
        .set(bearer(admin))
        .expect(200);
      const candidate = (
        candidates as { occupantId: string; name: string }[]
      ).find((item) => item.name.startsWith(name))!;
      const sent = email.sent.length;
      await http()
        .post(`${API}/tenant/council`)
        .set(bearer(admin))
        .send({ occupantId: candidate.occupantId, role })
        .expect(201);
      await email.waitForSent(sent + 1);
    };
    await appoint(unit102, SECRETARY.firstName, 'SECRETARIO');
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(SECRETARY.email) })
      .expect(200);
    await appoint(scenario.unitId, OWNER.firstName, 'MIEMBRO');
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
    await scenario
      .http()
      .post(`${SESSIONS}/${id}/cancel`)
      .set(bearer(scenario.council))
      .send({ reason: 'Falta de quórum previsto' })
      .expect(204);
    await markHeld(id);
    await reserve(id, { fileName: 'acta.pdf', sizeBytes: 100 }).expect(409);
  });
});
