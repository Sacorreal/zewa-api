import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { MembershipRoleName } from '../src/modules/users/entities/membership-role.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type { InMemoryEmailProvider } from './utils/fakes';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const RESIDENT = {
  email: 'residente@zewa.test',
  password: 'clave-residente-1',
};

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

describe('Acceso de los usuarios del conjunto (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let rootToken: string;
  const tenantIds: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const loginAsAdministrator = (nit: string, password: string) =>
    http().post(`${API}/auth/login/administrator`).send({ nit, password });

  const loginAsResident = (user: string, password: string) =>
    http().post(`${API}/auth/login/resident`).send({ email: user, password });

  /** Crea el cliente y activa a su administrador con la invitación recibida. */
  const createActiveClient = async (client: typeof PINOS) => {
    const { body } = await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail)
      .expect(201);
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastActivationTokenFor(client.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    return (body as { client: { id: string } }).client.id;
  };

  const seedResident = async (tenants: string[]) => {
    const users = dataSource.getRepository(User);
    const user = await users.save(
      users.create({
        email: RESIDENT.email,
        passwordHash: await new PasswordHasher().hash(RESIDENT.password),
        status: UserStatus.Active,
      }),
    );
    const memberships = dataSource.getRepository(Membership);
    for (const tenantId of tenants) {
      await memberships.save(
        memberships.create({
          userId: user.id,
          tenantId,
          status: MembershipStatus.Active,
          roles: [{ role: MembershipRoleName.Residente }],
        }),
      );
    }
  };

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;
    tenantIds.pinos = await createActiveClient(PINOS);
    tenantIds.robles = await createActiveClient(ROBLES);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('administrador del conjunto (NIT + contraseña)', () => {
    it.each(['900.123.456-8', '900123456', '900123456-8'])(
      'con el NIT %p obtiene una sesión del conjunto',
      async (nit) => {
        const { body } = await loginAsAdministrator(nit, ADMIN_PASSWORD).expect(
          200,
        );
        expect(body.tokens.scope).toBe('tenant');
        expect(body.tenant).toEqual({ id: tenantIds.pinos, name: PINOS.name });

        const current = await http()
          .get(`${API}/tenant/current`)
          .set(bearer(body.tokens.accessToken as string))
          .expect(200);
        expect(current.body.roles).toEqual(['ADMINISTRADOR']);
      },
    );

    it('la sesión del conjunto no sirve para el panel global', async () => {
      const { body } = await loginAsAdministrator(
        PINOS.taxId,
        ADMIN_PASSWORD,
      ).expect(200);
      await http()
        .get(`${API}/admin/clients`)
        .set(bearer(body.tokens.accessToken as string))
        .expect(403);
    });

    it('contraseña incorrecta y NIT desconocido responden el mismo 401', async () => {
      const wrongPassword = await loginAsAdministrator(
        PINOS.taxId,
        'clave-incorrecta',
      ).expect(401);
      const unknownNit = await loginAsAdministrator(
        '860002964-4',
        ADMIN_PASSWORD,
      ).expect(401);
      expect(wrongPassword.body.message).toBe(unknownNit.body.message);
    });

    it('un NIT mal formado se rechaza con 400', async () => {
      await loginAsAdministrator('123', ADMIN_PASSWORD).expect(400);
    });

    it('un conjunto suspendido no permite el acceso', async () => {
      await http()
        .patch(`${API}/admin/clients/${tenantIds.robles}/status`)
        .set(bearer(rootToken))
        .send({ status: 'SUSPENDED' })
        .expect(200);
      await loginAsAdministrator(ROBLES.taxId, ADMIN_PASSWORD).expect(401);
      await http()
        .patch(`${API}/admin/clients/${tenantIds.robles}/status`)
        .set(bearer(rootToken))
        .send({ status: 'ACTIVE' })
        .expect(200);
    });

    it('un administrador sin rol de residente no entra por el acceso de residentes', async () => {
      await loginAsResident(PINOS.administratorEmail, ADMIN_PASSWORD).expect(
        403,
      );
    });
  });

  describe('residentes y propietarios (correo + contraseña)', () => {
    beforeAll(() => seedResident([tenantIds.pinos, tenantIds.robles]));

    it('con varios conjuntos recibe una sesión de cuenta y la lista para elegir', async () => {
      const { body } = await loginAsResident(
        RESIDENT.email,
        RESIDENT.password,
      ).expect(200);
      expect(body.tokens.scope).toBe('account');
      expect(body.tenant).toBeNull();
      expect(
        (body.tenants as { id: string }[]).map(({ id }) => id).sort(),
      ).toEqual([tenantIds.pinos, tenantIds.robles].sort());

      const selection = await http()
        .post(`${API}/auth/tenant-session`)
        .set(bearer(body.tokens.accessToken as string))
        .send({ tenantId: tenantIds.robles })
        .expect(200);
      expect(selection.body.scope).toBe('tenant');
    });

    it('con un solo conjunto operable entra directo a él', async () => {
      await http()
        .patch(`${API}/admin/clients/${tenantIds.robles}/status`)
        .set(bearer(rootToken))
        .send({ status: 'SUSPENDED' })
        .expect(200);

      const { body } = await loginAsResident(
        RESIDENT.email.toUpperCase(),
        RESIDENT.password,
      ).expect(200);
      expect(body.tokens.scope).toBe('tenant');
      expect(body.tenant.id).toBe(tenantIds.pinos);
    });

    it('contraseña incorrecta responde 401 genérico', async () => {
      const { body } = await loginAsResident(
        RESIDENT.email,
        'clave-incorrecta',
      ).expect(401);
      expect(body.message).toBe('Correo o contraseña incorrectos.');
    });
  });

  describe('bloqueo por intentos fallidos', () => {
    it('tras el máximo de intentos el NIT queda bloqueado (429)', async () => {
      const maxAttempts = Number(process.env.AUTH_MAX_FAILED_LOGINS ?? 5);
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        await loginAsAdministrator(PINOS.taxId, 'clave-incorrecta').expect(401);
      }
      await loginAsAdministrator(PINOS.taxId, ADMIN_PASSWORD).expect(429);
    });
  });
});
