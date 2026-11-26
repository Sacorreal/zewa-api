import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { PasswordResetToken } from '../src/modules/auth/password-reset/entities/password-reset-token.entity';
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
const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
};
const ADMIN_PASSWORD = 'clave-administrador-1';
const RESIDENT = {
  email: 'residente@pinos.test',
  password: 'clave-residente-1',
};

describe('Recuperación de contraseña (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let tenantId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const requestForAdministrator = (nit: string) =>
    http()
      .post(`${API}/auth/password-reset/request/administrator`)
      .send({ nit });
  const requestForResident = (address: string) =>
    http()
      .post(`${API}/auth/password-reset/request/resident`)
      .send({ email: address });
  const validate = (token: string) =>
    http().post(`${API}/auth/password-reset/validate`).send({ token });
  const confirm = (token: string, password: string) =>
    http().post(`${API}/auth/password-reset/confirm`).send({ token, password });

  const loginAsAdministrator = (password: string) =>
    http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit: PINOS.taxId, password });
  const loginAsResident = (password: string) =>
    http()
      .post(`${API}/auth/login/resident`)
      .send({ email: RESIDENT.email, password });

  /** Solicita el enlace y devuelve el token que llegó por correo. */
  const requestTokenFor = async (
    send: () => request.Test,
    recipient: string,
  ): Promise<string> => {
    const sentBefore = email.sent.length;
    await send().expect(202);
    await email.waitForSent(sentBefore + 1);
    return email.lastTokenFor(recipient);
  };

  /** Permite pedir otro enlace sin esperar la espera mínima entre correos. */
  const skipCooldown = () =>
    dataSource.query(
      `UPDATE "password_reset_tokens" SET "created_at" = now() - interval '1 hour'`,
    );

  const expireResetTokens = () =>
    dataSource
      .getRepository(PasswordResetToken)
      .createQueryBuilder()
      .update()
      .set({ expiresAt: () => `now() - interval '1 minute'` })
      .execute();

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body: session } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    const { body: created } = await http()
      .post(`${API}/admin/clients`)
      .set(bearer(session.tokens.accessToken as string))
      .field('name', PINOS.name)
      .field('taxId', PINOS.taxId)
      .field('administratorEmail', PINOS.administratorEmail)
      .expect(201);
    tenantId = (created as { client: { id: string } }).client.id;
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(PINOS.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);

    const users = dataSource.getRepository(User);
    const resident = await users.save(
      users.create({
        email: RESIDENT.email,
        passwordHash: await new PasswordHasher().hash(RESIDENT.password),
        status: UserStatus.Active,
      }),
    );
    const memberships = dataSource.getRepository(Membership);
    await memberships.save(
      memberships.create({
        userId: resident.id,
        tenantId,
        status: MembershipStatus.Active,
        roles: [{ role: MembershipRoleName.Propietario }],
      }),
    );
  });

  beforeEach(skipCooldown);

  afterAll(async () => {
    await app.close();
  });

  describe('administrador (NIT)', () => {
    it('restablece la contraseña, cierra las sesiones y vuelve al login de administrador', async () => {
      const { body: previous } =
        await loginAsAdministrator(ADMIN_PASSWORD).expect(200);
      const token = await requestTokenFor(
        () => requestForAdministrator('900123456'),
        PINOS.administratorEmail,
      );

      const { body: preview } = await validate(token).expect(200);
      expect(preview).toMatchObject({
        email: 'a•••n@pinos.test',
        audience: 'ADMINISTRATOR',
      });

      const newPassword = 'clave-administrador-nueva';
      const { body } = await confirm(token, newPassword).expect(200);
      expect(body).toEqual({ audience: 'ADMINISTRATOR' });

      await loginAsAdministrator(ADMIN_PASSWORD).expect(401);
      await loginAsAdministrator(newPassword).expect(200);
      await http()
        .get(`${API}/auth/me`)
        .set(bearer(previous.tokens.accessToken as string))
        .expect(401);
      await http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: previous.tokens.refreshToken as string })
        .expect(401);
    });

    it('NIT de un conjunto inexistente: 202 con el mismo mensaje y sin correo', async () => {
      const sentBefore = email.sent.length;
      const { body: unknown } =
        await requestForAdministrator('860002964-4').expect(202);
      const { body: known } = await requestForAdministrator(PINOS.taxId).expect(
        202,
      );

      expect(unknown).toEqual(known);
      await email.waitForSent(sentBefore + 1);
      expect(email.sent).toHaveLength(sentBefore + 1);
    });

    it('un NIT mal formado se rechaza con 400', async () => {
      await requestForAdministrator('123').expect(400);
    });
  });

  describe('residente o propietario (correo)', () => {
    it('restablece la contraseña y desbloquea la cuenta', async () => {
      await dataSource
        .getRepository(User)
        .update(
          { email: RESIDENT.email },
          { lockedUntil: new Date(Date.now() + 3_600_000) },
        );
      const token = await requestTokenFor(
        () => requestForResident(' Residente@Pinos.test '),
        RESIDENT.email,
      );

      const newPassword = 'clave-residente-nueva';
      const { body } = await confirm(token, newPassword).expect(200);
      expect(body).toEqual({ audience: 'RESIDENT' });

      await loginAsResident(RESIDENT.password).expect(401);
      const { body: session } = await loginAsResident(newPassword).expect(200);
      expect(session.tokens.scope).toBe('tenant');
    });

    it('correo desconocido o del SUPERADMIN: 202 sin correo', async () => {
      const sentBefore = email.sent.length;
      await requestForResident('nadie@pinos.test').expect(202);
      await requestForResident(ROOT.email).expect(202);
      await requestForResident(PINOS.administratorEmail).expect(202);

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(email.sent).toHaveLength(sentBefore);
    });
  });

  describe('reglas del enlace', () => {
    it('sirve una sola vez', async () => {
      const token = await requestTokenFor(
        () => requestForResident(RESIDENT.email),
        RESIDENT.email,
      );
      await confirm(token, 'clave-residente-otra').expect(200);

      const { body } = await confirm(token, 'clave-residente-otra2').expect(
        400,
      );
      expect(body.message).toContain('ya fue utilizado');
    });

    it('pedir otro enlace invalida el anterior', async () => {
      const first = await requestTokenFor(
        () => requestForResident(RESIDENT.email),
        RESIDENT.email,
      );
      await skipCooldown();
      const second = await requestTokenFor(
        () => requestForResident(RESIDENT.email),
        RESIDENT.email,
      );

      await validate(first).expect(400);
      await validate(second).expect(200);
    });

    it('dentro de la espera mínima no envía otro correo', async () => {
      await requestTokenFor(
        () => requestForResident(RESIDENT.email),
        RESIDENT.email,
      );
      const sentBefore = email.sent.length;

      await requestForResident(RESIDENT.email).expect(202);

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(email.sent).toHaveLength(sentBefore);
    });

    it('un enlace vencido no sirve', async () => {
      const token = await requestTokenFor(
        () => requestForResident(RESIDENT.email),
        RESIDENT.email,
      );
      await expireResetTokens();

      const { body } = await confirm(token, 'clave-residente-tarde').expect(
        400,
      );
      expect(body.message).toContain('expiró');
    });

    it('la contraseña nueva cumple la política', async () => {
      const token = await requestTokenFor(
        () => requestForResident(RESIDENT.email),
        RESIDENT.email,
      );
      await confirm(token, 'corta').expect(400);
      await validate(token).expect(200);
    });

    it('un token inventado se rechaza', async () => {
      await validate('token-inventado').expect(400);
    });
  });
});
