import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { AuditAction } from '../src/modules/audit/audit-action';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { CouncilMember } from '../src/modules/council/entities/council-member.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type { InMemoryEmailProvider } from './utils/fakes';
import { createTestApp } from './utils/test-app';
import type { StructureBody } from './utils/structure';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';

const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
};
const ROBLES = {
  name: 'Conjunto Los Robles',
  taxId: '800197268-4',
  administratorEmail: 'admin@robles.test',
};

const PEOPLE = {
  ana: { firstName: 'Ana', lastName: 'Gómez', email: 'ana@pinos.test' },
  luis: { firstName: 'Luis', lastName: 'Pérez', email: 'luis@pinos.test' },
  sara: { firstName: 'Sara', lastName: 'Ríos', email: 'sara@pinos.test' },
  tom: { firstName: 'Tomás', lastName: 'Díaz', email: 'tomas@pinos.test' },
} as const;

interface MemberBody {
  id: string;
  role: string;
  status: string;
  memberName: string;
  memberEmail: string;
  property: { id: string; section: string; unit: string };
}

interface CandidateBody {
  occupantId: string;
  name: string;
  appointment: { id: string; role: string; status: string } | null;
}

describe('Consejo de administración (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let rootToken: string;
  let pinos: string;
  let robles: string;
  /** `torre-apartamento` → id del inmueble de Los Pinos. */
  const units = new Map<string, string>();
  /** correo → id de su relación de propietario. */
  const owners = new Map<string, string>();

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const createActiveClient = async (
    client: typeof PINOS,
    structure: string,
  ) => {
    await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail)
      .attach('structure', Buffer.from(`torre;apartamento\n${structure}`), {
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
    const { body } = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit: client.taxId, password: ADMIN_PASSWORD })
      .expect(200);
    return body.tokens.accessToken as string;
  };

  const registerOccupant = async (
    unit: string,
    person: (typeof PEOPLE)[keyof typeof PEOPLE],
    relation: 'OWNER' | 'LESSEE' = 'OWNER',
  ) => {
    const { body } = await http()
      .post(`${API}/tenant/properties/${units.get(unit)}/occupants`)
      .set(bearer(pinos))
      .send({ ...person, relation })
      .expect(201);
    return (body as { id: string }).id;
  };

  const appoint = (occupantId: string, role: string, token = pinos) =>
    http()
      .post(`${API}/tenant/council`)
      .set(bearer(token))
      .send({ occupantId, role });

  const council = async (history = false) =>
    (
      await http()
        .get(`${API}/tenant/council${history ? '?history=true' : ''}`)
        .set(bearer(pinos))
        .expect(200)
    ).body as MemberBody[];

  /** Token del último correo de nombramiento enviado a `to`. */
  const acceptanceToken = async (to: string, sentCount: number) => {
    await email.waitForSent(sentCount);
    return email.lastTokenFor(to);
  };

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    pinos = await createActiveClient(PINOS, '1;101\n1;102\n2;201');
    robles = await createActiveClient(ROBLES, '1;101');

    const { body: structure } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(pinos))
      .expect(200);
    for (const { section, units: list } of (structure as StructureBody)
      .sections) {
      for (const { id, unit } of list) units.set(`${section}-${unit}`, id);
    }

    await http()
      .patch(`${API}/tenant/properties/${units.get('1-102')}`)
      .set(bearer(pinos))
      .send({ occupancy: 'LEASED' })
      .expect(200);

    owners.set(PEOPLE.ana.email, await registerOccupant('1-101', PEOPLE.ana));
    owners.set(PEOPLE.luis.email, await registerOccupant('1-101', PEOPLE.luis));
    owners.set(PEOPLE.sara.email, await registerOccupant('2-201', PEOPLE.sara));
    owners.set(
      PEOPLE.tom.email,
      await registerOccupant('1-102', PEOPLE.tom, 'LESSEE'),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('lista los propietarios de un inmueble como candidatos', async () => {
    const { body } = await http()
      .get(`${API}/tenant/council/candidates`)
      .query({ propertyId: units.get('1-101') })
      .set(bearer(pinos))
      .expect(200);
    const candidates = body as CandidateBody[];
    expect(candidates.map(({ name }) => name)).toEqual([
      'Ana Gómez',
      'Luis Pérez',
    ]);
    expect(candidates.every(({ appointment }) => appointment === null)).toBe(
      true,
    );
  });

  it('nombra, envía el correo y queda en firme al aceptar', async () => {
    const sent = email.sent.length;
    const { body } = await appoint(
      owners.get(PEOPLE.ana.email)!,
      'PRESIDENTE',
    ).expect(201);
    const member = body as MemberBody;
    expect(member).toMatchObject({
      role: 'PRESIDENTE',
      status: 'PENDING',
      memberName: 'Ana Gómez',
      memberEmail: PEOPLE.ana.email,
      property: { section: '1', unit: '101' },
    });

    const token = await acceptanceToken(PEOPLE.ana.email, sent + 1);
    const { body: preview } = await http()
      .post(`${API}/council/acceptance/validate`)
      .send({ token })
      .expect(200);
    expect(preview).toMatchObject({
      tenantName: PINOS.name,
      memberName: 'Ana Gómez',
      role: 'PRESIDENTE',
      propertyLabel: 'Torre 1 - Apartamento 101',
    });

    const { body: result } = await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token })
      .expect(200);
    expect(result).toEqual({ status: 'ACTIVE' });

    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token })
      .expect(400);
    expect((await council())[0].status).toBe('ACTIVE');
  });

  it('respeta los cupos de presidente y por persona', async () => {
    await appoint(owners.get(PEOPLE.luis.email)!, 'PRESIDENTE').expect(409);
    await appoint(owners.get(PEOPLE.ana.email)!, 'MIEMBRO').expect(409);
  });

  it('solo nombra propietarios del conjunto', async () => {
    await appoint(owners.get(PEOPLE.tom.email)!, 'MIEMBRO').expect(400);
    await appoint(owners.get(PEOPLE.luis.email)!, 'MIEMBRO', robles).expect(
      400,
    );
  });

  it('pide una nueva aceptación al cambiar el rol y anula el enlace anterior', async () => {
    const sent = email.sent.length;
    const { body } = await appoint(
      owners.get(PEOPLE.luis.email)!,
      'MIEMBRO',
    ).expect(201);
    const luis = body as MemberBody;
    const firstToken = await acceptanceToken(PEOPLE.luis.email, sent + 1);
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: firstToken })
      .expect(200);

    const { body: changed } = await http()
      .patch(`${API}/tenant/council/${luis.id}`)
      .set(bearer(pinos))
      .send({ role: 'SECRETARIO' })
      .expect(200);
    expect(changed).toMatchObject({ role: 'SECRETARIO', status: 'PENDING' });

    const secondToken = await acceptanceToken(PEOPLE.luis.email, sent + 2);
    expect(secondToken).not.toBe(firstToken);

    await http()
      .post(`${API}/tenant/council/${luis.id}/resend`)
      .set(bearer(pinos))
      .expect(200);
    const thirdToken = await acceptanceToken(PEOPLE.luis.email, sent + 3);
    await http()
      .post(`${API}/council/acceptance/validate`)
      .send({ token: secondToken })
      .expect(400);

    const { body: declined } = await http()
      .post(`${API}/council/acceptance/decline`)
      .send({ token: thirdToken })
      .expect(200);
    expect(declined).toEqual({ status: 'DECLINED' });
    expect((await council()).map(({ id }) => id)).not.toContain(luis.id);
  });

  it('rechaza un enlace vencido', async () => {
    const sent = email.sent.length;
    const { body } = await appoint(
      owners.get(PEOPLE.sara.email)!,
      'SECRETARIO',
    ).expect(201);
    const token = await acceptanceToken(PEOPLE.sara.email, sent + 1);
    await dataSource
      .getRepository(CouncilMember)
      .update(
        { id: (body as MemberBody).id },
        { tokenExpiresAt: new Date(Date.now() - 1000) },
      );

    expect(
      (await council()).find(({ id }) => id === (body as MemberBody).id)
        ?.status,
    ).toBe('EXPIRED');
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token })
      .expect(400);
  });

  it('impide quitar del censo a un miembro sin retirarlo antes del consejo', async () => {
    await http()
      .delete(`${API}/tenant/occupants/${owners.get(PEOPLE.sara.email)}`)
      .set(bearer(pinos))
      .expect(409);
  });

  it('retira al miembro, libera el cupo y conserva el historial', async () => {
    const sara = (await council()).find(
      ({ memberEmail }) => memberEmail === PEOPLE.sara.email,
    )!;
    const sent = email.sent.length;
    await http()
      .delete(`${API}/tenant/council/${sara.id}`)
      .set(bearer(pinos))
      .expect(204);
    await email.waitForSent(sent + 1);
    expect(email.sent.at(-1)?.to).toContain(PEOPLE.sara.email);

    await http()
      .patch(`${API}/tenant/council/${sara.id}`)
      .set(bearer(pinos))
      .send({ role: 'MIEMBRO' })
      .expect(409);

    const history = await council(true);
    expect(history.find(({ id }) => id === sara.id)?.status).toBe('REMOVED');

    await appoint(owners.get(PEOPLE.sara.email)!, 'SECRETARIO').expect(201);

    await expect(
      dataSource.getRepository(CouncilMember).delete({ id: sara.id }),
    ).rejects.toThrow();

    const actions = await dataSource
      .getRepository(AuditLog)
      .find({ where: { entityId: sara.id }, order: { createdAt: 'ASC' } });
    expect(actions.map(({ action }) => action)).toEqual([
      AuditAction.CouncilMemberAppointed,
      AuditAction.CouncilMemberRemoved,
    ]);
  });

  it('aísla el consejo por conjunto', async () => {
    const [member] = await council();
    await http()
      .delete(`${API}/tenant/council/${member.id}`)
      .set(bearer(robles))
      .expect(404);
    const { body } = await http()
      .get(`${API}/tenant/council`)
      .set(bearer(robles))
      .expect(200);
    expect(body).toEqual([]);
  });

  describe('correo de notificaciones del consejo', () => {
    const settingsPath = `${API}/tenant/council/settings`;
    const COUNCIL_EMAIL = 'consejo@pinos.test';

    const saveEmail = (notificationEmail: string | null, token = pinos) =>
      http().put(settingsPath).set(bearer(token)).send({ notificationEmail });

    it('empieza sin correo registrado', async () => {
      const { body } = await http()
        .get(settingsPath)
        .set(bearer(pinos))
        .expect(200);
      expect(body).toEqual({ notificationEmail: null, updatedAt: null });
    });

    it('rechaza un correo no válido', async () => {
      await saveEmail('no-es-correo').expect(400);
    });

    it('registra el correo, lo confirma a esa dirección y lo audita', async () => {
      const sent = email.sent.length;
      const { body } = await saveEmail('  Consejo@Pinos.test ').expect(200);
      expect(body).toMatchObject({ notificationEmail: COUNCIL_EMAIL });

      await email.waitForSent(sent + 1);
      expect(email.sent.at(-1)).toMatchObject({ to: [COUNCIL_EMAIL] });

      const audits = await dataSource.getRepository(AuditLog).findBy({
        action: AuditAction.CouncilSettingsUpdated,
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].newValues).toEqual({ notificationEmail: COUNCIL_EMAIL });
    });

    it('no reenvía la confirmación ni audita si el correo no cambia', async () => {
      const sent = email.sent.length;
      await saveEmail(COUNCIL_EMAIL).expect(200);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(email.sent).toHaveLength(sent);
      expect(
        await dataSource.getRepository(AuditLog).countBy({
          action: AuditAction.CouncilSettingsUpdated,
        }),
      ).toBe(1);
    });

    it('aísla el correo por conjunto y permite quitarlo', async () => {
      const { body: other } = await http()
        .get(settingsPath)
        .set(bearer(robles))
        .expect(200);
      expect(other).toMatchObject({ notificationEmail: null });

      const { body } = await saveEmail('').expect(200);
      expect(body).toMatchObject({ notificationEmail: null });
    });
  });
});
