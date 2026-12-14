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
import { JPEG_BYTES, PNG_BYTES } from '../src/utils/image/image.fixtures';
import type {
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import type { StructureBody } from './utils/structure';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const PASSWORD = 'clave-persona-segura-1';
const NEW_PASSWORD = 'clave-persona-nueva-22';

const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
};

const PEOPLE = {
  ana: {
    firstName: 'Ana',
    lastName: 'Gómez',
    email: 'ana@pinos.test',
    documentType: 'CC',
    documentNumber: '1023456789',
  },
  luis: { firstName: 'Luis', lastName: 'Pérez', email: 'luis@pinos.test' },
} as const;
type Person = (typeof PEOPLE)[keyof typeof PEOPLE];

interface ProfileBody {
  firstName: string;
  lastName: string;
  documentNumber: string | null;
  email: string;
  phone: string | null;
  roles: string[];
  councilSeat: { role: string; termStartsOn: string | null } | null;
  hasSignature: boolean;
}

interface SignatureBody {
  url: string | null;
}

describe('Perfil propio: datos, contraseña y firma (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  const units = new Map<string, string>();
  const tokens = new Map<string, string>();

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const as = (person: Person) => bearer(tokens.get(person.email)!);

  const loginAsResident = (person: Person, password = PASSWORD) =>
    http()
      .post(`${API}/auth/login/resident`)
      .send({ email: person.email, password });

  const activateAccountDirectly = async (person: Person) => {
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: person.email });
    await dataSource.getRepository(User).update(user.id, {
      status: UserStatus.Active,
      passwordHash: await new PasswordHasher().hash(PASSWORD),
    });
    await dataSource
      .getRepository(Membership)
      .update({ userId: user.id }, { status: MembershipStatus.Active });
  };

  const uploadSignature = (
    person: Person,
    body: Buffer,
    file = { filename: 'firma.png', contentType: 'image/png' },
  ) =>
    http()
      .put(`${API}/tenant/me/signature`)
      .set(as(person))
      .attach('file', body, file);

  beforeAll(async () => {
    ({ app, dataSource, email, storage } = await createTestApp());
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
      .attach('structure', Buffer.from('torre;apartamento\n1;101\n1;102'), {
        filename: 'estructura.csv',
        contentType: 'text/csv',
      })
      .expect(201);
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(PINOS.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    const { body: admin } = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit: PINOS.taxId, password: ADMIN_PASSWORD })
      .expect(200);
    const pinos = admin.tokens.accessToken as string;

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
      return (body as { id: string }).id;
    };
    const anaOccupant = await register('1-101', PEOPLE.ana);
    await register('1-102', PEOPLE.luis);

    // Ana es consejera (acepta el nombramiento); Luis, solo propietario.
    const sent = email.sent.length;
    await http()
      .post(`${API}/tenant/council`)
      .set(bearer(pinos))
      .send({ occupantId: anaOccupant, role: 'PRESIDENTE' })
      .expect(201);
    await email.waitForSent(sent + 1);
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(PEOPLE.ana.email) })
      .expect(200);

    for (const person of [PEOPLE.ana, PEOPLE.luis]) {
      await activateAccountDirectly(person);
      const { body } = await loginAsResident(person).expect(200);
      tokens.set(person.email, body.tokens.accessToken as string);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('CA-09: la persona ve sus datos del censo, sus roles y su cargo en el consejo', async () => {
    const { body } = await http()
      .get(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .expect(200);
    expect(body as ProfileBody).toMatchObject({
      firstName: 'Ana',
      lastName: 'Gómez',
      documentNumber: '1023456789',
      email: PEOPLE.ana.email,
      councilSeat: { role: 'PRESIDENTE' },
      hasSignature: false,
    });
    expect((body as ProfileBody).roles).toEqual(
      expect.arrayContaining(['PROPIETARIO', 'CONSEJO_ADMINISTRACION']),
    );

    const { body: luis } = await http()
      .get(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.luis))
      .expect(200);
    expect((luis as ProfileBody).councilSeat).toBeNull();
  });

  it('CA-09: solo edita su teléfono; nombre o documento responden 400', async () => {
    await http()
      .patch(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .send({ phone: '3001234567', firstName: 'Otra' })
      .expect(400);
    await http()
      .patch(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .send({ documentNumber: '999999' })
      .expect(400);
    await http()
      .patch(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .send({ phone: 'abc' })
      .expect(400);

    const { body } = await http()
      .patch(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .send({ phone: ' 300 123 4567 ' })
      .expect(200);
    expect(body as ProfileBody).toMatchObject({
      phone: '300 123 4567',
      firstName: 'Ana',
    });

    const audit = await dataSource
      .getRepository(AuditLog)
      .findOneBy({ action: AuditAction.MemberProfileUpdated });
    expect(audit?.newValues).toEqual({ phone: '300 123 4567' });
  });

  it('CA-09 y CA-10: carga una firma PNG; rechaza JPG y archivos renombrados', async () => {
    await uploadSignature(PEOPLE.ana, JPEG_BYTES, {
      filename: 'firma.jpg',
      contentType: 'image/jpeg',
    }).expect(400);
    await uploadSignature(PEOPLE.ana, Buffer.from('no soy una imagen')).expect(
      400,
    );

    const { body } = await uploadSignature(PEOPLE.ana, PNG_BYTES).expect(200);
    const firstUrl = (body as SignatureBody).url!;
    expect(firstUrl).toContain('/signatures/');

    const { body: profile } = await http()
      .get(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .expect(200);
    expect((profile as ProfileBody).hasSignature).toBe(true);

    // Reemplazarla borra la imagen anterior del storage.
    const { body: replaced } = await uploadSignature(
      PEOPLE.ana,
      PNG_BYTES,
    ).expect(200);
    const signatureKeys = [...storage.objects.keys()].filter((key) =>
      key.includes('/signatures/'),
    );
    expect(signatureKeys).toHaveLength(1);
    expect((replaced as SignatureBody).url).not.toBe(firstUrl);
  });

  it('CA-11: cada persona solo ve y cambia su propia firma', async () => {
    const { body } = await http()
      .get(`${API}/tenant/me/signature`)
      .set(as(PEOPLE.luis))
      .expect(200);
    expect((body as SignatureBody).url).toBeNull();
    await http()
      .delete(`${API}/tenant/me/signature`)
      .set(as(PEOPLE.luis))
      .expect(404);

    const { body: ana } = await http()
      .get(`${API}/tenant/me/signature`)
      .set(as(PEOPLE.ana))
      .expect(200);
    expect((ana as SignatureBody).url).not.toBeNull();

    await http()
      .delete(`${API}/tenant/me/signature`)
      .set(as(PEOPLE.ana))
      .expect(204);
    const keys = [...storage.objects.keys()].filter((key) =>
      key.includes('/signatures/'),
    );
    expect(keys).toHaveLength(0);
    const removed = await dataSource
      .getRepository(AuditLog)
      .findOneBy({ action: AuditAction.MemberSignatureRemoved });
    expect(removed).not.toBeNull();
  });

  it('CA-09 y CA-12: cambia la contraseña con la actual y cierra las demás sesiones', async () => {
    const { body: other } = await loginAsResident(PEOPLE.ana).expect(200);
    const otherRefresh = other.tokens.refreshToken as string;

    await http()
      .post(`${API}/auth/me/password`)
      .set(as(PEOPLE.ana))
      .send({
        currentPassword: 'clave-equivocada-1',
        newPassword: NEW_PASSWORD,
      })
      .expect(400);
    await http()
      .post(`${API}/auth/me/password`)
      .set(as(PEOPLE.ana))
      .send({ currentPassword: PASSWORD, newPassword: 'corta' })
      .expect(400);

    await http()
      .post(`${API}/auth/me/password`)
      .set(as(PEOPLE.ana))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
      .expect(204);

    // La sesión actual sigue; la otra queda cerrada.
    await http()
      .get(`${API}/tenant/me/profile`)
      .set(as(PEOPLE.ana))
      .expect(200);
    await http()
      .get(`${API}/tenant/me/profile`)
      .set(bearer(other.tokens.accessToken as string))
      .expect(401);
    await http()
      .post(`${API}/auth/refresh`)
      .send({ refreshToken: otherRefresh })
      .expect(401);

    await loginAsResident(PEOPLE.ana).expect(401);
    await loginAsResident(PEOPLE.ana, NEW_PASSWORD).expect(200);

    const audit = await dataSource
      .getRepository(AuditLog)
      .findOneBy({ action: AuditAction.PasswordChanged });
    expect(audit).not.toBeNull();
  });

  it('sin sesión no hay perfil', async () => {
    await http().get(`${API}/tenant/me/profile`).expect(401);
    await http().post(`${API}/auth/me/password`).send({}).expect(401);
  });
});
