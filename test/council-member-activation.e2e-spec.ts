import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { AuditAction } from '../src/modules/audit/audit-action';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type { InMemoryEmailProvider } from './utils/fakes';
import type { StructureBody } from './utils/structure';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const MEMBER_PASSWORD = 'clave-consejera-segura-1';
const NEW_MEMBER_PASSWORD = 'clave-consejera-nueva-2';

const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
};

const PEOPLE = {
  ana: { firstName: 'Ana', lastName: 'Gómez', email: 'ana@pinos.test' },
  luis: { firstName: 'Luis', lastName: 'Pérez', email: 'luis@pinos.test' },
  sara: { firstName: 'Sara', lastName: 'Ríos', email: 'sara@pinos.test' },
} as const;
type Person = (typeof PEOPLE)[keyof typeof PEOPLE];

interface MemberBody {
  id: string;
  status: string;
  memberEmail: string;
  accountStatus: string | null;
}

const ACTIVATION_SUBJECT = 'activa tu cuenta';

describe('Activación de cuentas de los consejeros (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let pinos: string;
  const units = new Map<string, string>();
  const owners = new Map<string, string>();
  const members = new Map<string, string>();

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const activationEmailsTo = (to: string) =>
    email.sent.filter(
      (message) =>
        message.to.includes(to) && message.subject.includes(ACTIVATION_SUBJECT),
    );

  const council = async () =>
    (await http().get(`${API}/tenant/council`).set(bearer(pinos)).expect(200))
      .body as MemberBody[];

  const memberOf = async (person: Person) =>
    (await council()).find(({ memberEmail }) => memberEmail === person.email)!;

  const loginAsResident = (person: Person, password = MEMBER_PASSWORD) =>
    http()
      .post(`${API}/auth/login/resident`)
      .send({ email: person.email, password });

  /** Nombra a la persona y acepta desde el enlace del correo; devuelve el id del nombramiento. */
  const seat = async (person: Person, role: string) => {
    const sent = email.sent.length;
    const { body } = await http()
      .post(`${API}/tenant/council`)
      .set(bearer(pinos))
      .send({ occupantId: owners.get(person.email), role })
      .expect(201);
    const id = (body as MemberBody).id;
    members.set(person.email, id);
    await email.waitForSent(sent + 1);
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(person.email) })
      .expect(200);
    return id;
  };

  /** Simula una cuenta ya activa (la activación de residentes aún no existe). */
  const activateAccountDirectly = async (person: Person) => {
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: person.email });
    await dataSource.getRepository(User).update(user.id, {
      status: UserStatus.Active,
      passwordHash: await new PasswordHasher().hash(MEMBER_PASSWORD),
    });
    await dataSource
      .getRepository(Membership)
      .update({ userId: user.id }, { status: MembershipStatus.Active });
  };

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body: root } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);

    await http()
      .post(`${API}/admin/clients`)
      .set(bearer(root.tokens.accessToken as string))
      .field('name', PINOS.name)
      .field('taxId', PINOS.taxId)
      .field('administratorEmail', PINOS.administratorEmail)
      .attach(
        'structure',
        Buffer.from('torre;apartamento\n1;101\n1;102\n2;201'),
        {
          filename: 'estructura.csv',
          contentType: 'text/csv',
        },
      )
      .expect(201);

    // CA-07: la activación del administrador sigue siendo de ZEWA y vuelve a su login.
    const adminToken = email.lastTokenFor(PINOS.administratorEmail);
    const adminEmail = email.sent.at(-1)!;
    expect(adminEmail.from).toContain('ZEWA');
    const { body: adminPreview } = await http()
      .post(`${API}/auth/invitations/validate`)
      .send({ token: adminToken })
      .expect(200);
    expect(adminPreview).toMatchObject({
      audience: 'ADMINISTRATOR',
      clientName: PINOS.name,
    });
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({ token: adminToken, password: ADMIN_PASSWORD })
      .expect(200);
    const { body: admin } = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit: PINOS.taxId, password: ADMIN_PASSWORD })
      .expect(200);
    pinos = admin.tokens.accessToken as string;

    const { body: structure } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(pinos))
      .expect(200);
    for (const { section, units: list } of (structure as StructureBody)
      .sections) {
      for (const { id, unit } of list) units.set(`${section}-${unit}`, id);
    }
    const register = async (unit: string, person: Person) => {
      const { body } = await http()
        .post(`${API}/tenant/properties/${units.get(unit)}/occupants`)
        .set(bearer(pinos))
        .send({ ...person, relation: 'OWNER' })
        .expect(201);
      owners.set(person.email, (body as { id: string }).id);
    };
    await register('1-101', PEOPLE.ana);
    await register('1-102', PEOPLE.luis);
    await register('2-201', PEOPLE.sara);
  });

  afterAll(async () => {
    await app.close();
  });

  it('CA-04: al aceptar el nombramiento, envía la activación a nombre del conjunto', async () => {
    const sent = email.sent.length;
    await seat(PEOPLE.ana, 'PRESIDENTE');
    await email.waitForSent(sent + 2);

    const [activation] = activationEmailsTo(PEOPLE.ana.email);
    expect(activation.from).toContain(PINOS.name);
    expect(activation.text).toContain('/activar?token=');
    expect(activation.text).toContain('/iniciar-sesion?modo=residente');

    const { body: preview } = await http()
      .post(`${API}/auth/invitations/validate`)
      .send({ token: email.lastTokenFor(PEOPLE.ana.email) })
      .expect(200);
    expect(preview).toMatchObject({
      audience: 'MEMBER',
      clientName: PINOS.name,
      email: PEOPLE.ana.email,
      requiresPassword: true,
    });
    expect((await memberOf(PEOPLE.ana)).accountStatus).toBe('ACTIVATION_SENT');

    const audit = await dataSource.getRepository(AuditLog).findOneBy({
      action: AuditAction.CouncilMemberActivationSent,
      entityId: members.get(PEOPLE.ana.email),
    });
    expect(audit).not.toBeNull();
  });

  it('CA-06: reenviar invalida el enlace anterior', async () => {
    const previous = email.lastTokenFor(PEOPLE.ana.email);
    const sent = email.sent.length;
    const { body } = await http()
      .post(`${API}/tenant/council/${members.get(PEOPLE.ana.email)}/activation`)
      .set(bearer(pinos))
      .expect(200);
    expect((body as MemberBody).accountStatus).toBe('ACTIVATION_SENT');
    await email.waitForSent(sent + 1);

    const current = email.lastTokenFor(PEOPLE.ana.email);
    expect(current).not.toBe(previous);
    await http()
      .post(`${API}/auth/invitations/validate`)
      .send({ token: previous })
      .expect(400);
    await http()
      .post(`${API}/auth/invitations/validate`)
      .send({ token: current })
      .expect(200);
  });

  it('CA-05: tras activar, el consejero entra por el acceso de residentes', async () => {
    const token = email.lastTokenFor(PEOPLE.ana.email);
    await loginAsResident(PEOPLE.ana).expect(401);

    const { body: accepted } = await http()
      .post(`${API}/auth/invitations/accept`)
      .send({ token, password: MEMBER_PASSWORD })
      .expect(200);
    expect(accepted).toMatchObject({ audience: 'MEMBER' });

    const { body: session } = await loginAsResident(PEOPLE.ana).expect(200);
    expect(session.tenant).toMatchObject({ name: PINOS.name });
    expect((await memberOf(PEOPLE.ana)).accountStatus).toBe('ACTIVE');

    // CA-06: un enlace usado responde con el error de siempre.
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({ token, password: MEMBER_PASSWORD })
      .expect(400);
    await http()
      .post(`${API}/tenant/council/${members.get(PEOPLE.ana.email)}/activation`)
      .set(bearer(pinos))
      .expect(409);

    // Con su sesión iniciada, la consejera cambia su contraseña.
    await http()
      .post(`${API}/auth/me/password`)
      .set(bearer(session.tokens.accessToken as string))
      .send({
        currentPassword: MEMBER_PASSWORD,
        newPassword: NEW_MEMBER_PASSWORD,
      })
      .expect(204);
    await loginAsResident(PEOPLE.ana).expect(401);
    const { body: renewed } = await loginAsResident(
      PEOPLE.ana,
      NEW_MEMBER_PASSWORD,
    ).expect(200);

    // Vuelve a la original: las demás pruebas inician sesión con ella.
    await http()
      .post(`${API}/auth/me/password`)
      .set(bearer(renewed.tokens.accessToken as string))
      .send({
        currentPassword: NEW_MEMBER_PASSWORD,
        newPassword: MEMBER_PASSWORD,
      })
      .expect(204);
  });

  it('CA-04: quien ya tiene cuenta activa no recibe la activación', async () => {
    await activateAccountDirectly(PEOPLE.luis);
    await seat(PEOPLE.luis, 'SECRETARIO');
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(activationEmailsTo(PEOPLE.luis.email)).toHaveLength(0);
    expect((await memberOf(PEOPLE.luis)).accountStatus).toBe('ACTIVE');
  });

  it('envía la activación a los pendientes y registra los envíos fallidos', async () => {
    const beforeAppointment = email.sent.length;
    const { body: appointed } = await http()
      .post(`${API}/tenant/council`)
      .set(bearer(pinos))
      .send({ occupantId: owners.get(PEOPLE.sara.email), role: 'MIEMBRO' })
      .expect(201);
    // Solo los nombramientos en firme reciben la activación.
    await http()
      .post(`${API}/tenant/council/${(appointed as MemberBody).id}/activation`)
      .set(bearer(pinos))
      .expect(409);

    await email.waitForSent(beforeAppointment + 1);
    const sent = email.sent.length;
    email.failNextTo(PEOPLE.sara.email);
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(PEOPLE.sara.email) })
      .expect(200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(email.sent).toHaveLength(sent);
    expect((await memberOf(PEOPLE.sara)).accountStatus).toBe(
      'ACTIVATION_FAILED',
    );

    const { body } = await http()
      .post(`${API}/tenant/council/activations`)
      .set(bearer(pinos))
      .expect(200);
    expect(body).toEqual({ sent: 1 });
    await email.waitForSent(sent + 1);
    expect(activationEmailsTo(PEOPLE.sara.email)).toHaveLength(1);
    expect((await memberOf(PEOPLE.sara)).accountStatus).toBe('ACTIVATION_SENT');
  });

  it('CA-08: un consejero retirado sin otros roles vigentes no inicia sesión', async () => {
    await http()
      .delete(`${API}/tenant/council/${members.get(PEOPLE.ana.email)}`)
      .set(bearer(pinos))
      .expect(204);
    // Sigue siendo propietaria (rol vigente) hasta salir del censo.
    await loginAsResident(PEOPLE.ana).expect(200);
    await http()
      .delete(`${API}/tenant/occupants/${owners.get(PEOPLE.ana.email)}`)
      .set(bearer(pinos))
      .expect(204);

    await loginAsResident(PEOPLE.ana).expect(403);
  });
});
