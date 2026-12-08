import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { AuditAction } from '../src/modules/audit/audit-action';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { Capability } from '../src/modules/authorization/entities/capability.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import { todayInColombia } from '../src/utils/colombia-date';
import type { InMemoryEmailProvider } from './utils/fakes';
import type { StructureBody } from './utils/structure';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const PERSON_PASSWORD = 'clave-persona-segura-1';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');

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
const CAROLINA = {
  email: 'carolina@contable.test',
  firstName: 'Carolina',
  lastName: 'Mejía',
};

interface AssignmentBody {
  id: string;
  role: string;
  status: string;
  endsOn: string | null;
  revocationReason: string | null;
  contract: { counterpartyName: string; subject: string } | null;
}
interface MemberDetailBody {
  id: string;
  userId: string;
  status: string;
  roles: string[];
  self: boolean;
  assignments: AssignmentBody[];
  complements: {
    occupancies: { relation: string }[];
    proxyAuthorizations: { id: string; status: string }[];
  };
}

const daysFromToday = (days: number) => {
  const date = new Date(`${todayInColombia()}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

describe('Roles y responsabilidades por conjunto (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let rootToken: string;
  let pinos: string;
  let robles: string;
  let pinosId: string;
  let roblesId: string;
  let carolinaPinos: MemberDetailBody;
  let carolinaRobles: MemberDetailBody;
  const units = new Map<string, string>();

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const createActiveClient = async (
    client: typeof PINOS,
    structure: string,
  ) => {
    const { body: created } = await http()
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
    return {
      token: body.tokens.accessToken as string,
      id: (created as { client: { id: string } }).client.id,
    };
  };

  const link = (token: string, body: Record<string, unknown>) =>
    http().post(`${API}/tenant/members`).set(bearer(token)).send(body);

  const assign = (token: string, membershipId: string, body: object) =>
    http()
      .post(`${API}/tenant/members/${membershipId}/roles`)
      .set(bearer(token))
      .send(body);

  const detail = async (token: string, membershipId: string) =>
    (
      await http()
        .get(`${API}/tenant/members/${membershipId}`)
        .set(bearer(token))
        .expect(200)
    ).body as MemberDetailBody;

  const activeAssignment = (member: MemberDetailBody, role: string) =>
    member.assignments.find((a) => a.role === role && a.status === 'ACTIVE')!;

  const capabilityId = async (key: string) =>
    (await dataSource.getRepository(Capability).findOneByOrFail({ key })).id;

  const setRoleCapabilities = (role: string, capabilityIds: string[]) =>
    http()
      .put(`${API}/admin/roles/${role}/capabilities`)
      .set(bearer(rootToken))
      .send({ capabilityIds })
      .expect(200);

  /** Activa la cuenta de una persona vinculada para que pueda iniciar sesión. */
  const activatePerson = async (userEmail: string) => {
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
  };

  /** Sesión de la persona en el conjunto pedido (elige si tiene varios). */
  const personSession = async (tenantId: string) => {
    const { body } = await http()
      .post(`${API}/auth/login/resident`)
      .send({ email: CAROLINA.email, password: PERSON_PASSWORD })
      .expect(200);
    if (body.tokens.scope === 'tenant')
      return body.tokens.accessToken as string;
    const { body: selected } = await http()
      .post(`${API}/auth/tenant-session`)
      .set(bearer(body.tokens.accessToken as string))
      .send({ tenantId })
      .expect(200);
    return selected.accessToken as string;
  };

  const current = async (token: string) =>
    (await http().get(`${API}/tenant/current`).set(bearer(token)).expect(200))
      .body as { id: string; roles: string[]; capabilities: string[] };

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    ({ token: pinos, id: pinosId } = await createActiveClient(
      PINOS,
      '1;101\n1;102',
    ));
    ({ token: robles, id: roblesId } = await createActiveClient(
      ROBLES,
      '1;101',
    ));

    const { body: structure } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(pinos))
      .expect(200);
    for (const { section, units: list } of (structure as StructureBody)
      .sections) {
      for (const { id, unit } of list) units.set(`${section}-${unit}`, id);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  describe('vincular y asignar roles manuales', () => {
    it('vincula a una persona con su primer rol y la muestra en la ficha', async () => {
      const { body } = await link(pinos, {
        ...CAROLINA,
        role: 'CONTADOR',
        counterpartyType: 'PERSON',
        counterpartyName: 'Carolina Mejía',
        contractSubject: 'Contabilidad del conjunto',
      }).expect(201);
      carolinaPinos = body as MemberDetailBody;
      expect(carolinaPinos.status).toBe('PENDING');
      expect(carolinaPinos.roles).toEqual(['CONTADOR']);
      expect(
        activeAssignment(carolinaPinos, 'CONTADOR').contract,
      ).toMatchObject({
        counterpartyName: 'Carolina Mejía',
        subject: 'Contabilidad del conjunto',
      });
    });

    it('el contador exige los datos del contrato', async () => {
      const { body } = await link(pinos, {
        email: 'sin-contrato@pinos.test',
        firstName: 'Sin',
        lastName: 'Contrato',
        role: 'REVISOR_FISCAL',
      }).expect(400);
      expect(JSON.stringify(body.message)).toContain('counterparty');
    });

    it('acumula roles sobre la misma membresía y no duplica el vigente', async () => {
      await assign(pinos, carolinaPinos.id, { role: 'OPERADOR' }).expect(201);
      const { body } = await assign(pinos, carolinaPinos.id, {
        role: 'OPERADOR',
      }).expect(409);
      expect(body.message).toBeDefined();
      carolinaPinos = await detail(pinos, carolinaPinos.id);
      expect(carolinaPinos.roles.sort()).toEqual(['CONTADOR', 'OPERADOR']);
    });

    it('los roles con módulo propio no se asignan a mano', async () => {
      for (const role of [
        'PROPIETARIO',
        'CONSEJO_ADMINISTRACION',
        'APODERADO',
        'ADMINISTRADOR',
      ]) {
        await assign(pinos, carolinaPinos.id, { role }).expect(400);
      }
    });

    it('nadie gestiona sus propios roles', async () => {
      const admin = await dataSource.getRepository(Membership).findOneOrFail({
        where: { tenantId: pinosId, user: { email: PINOS.administratorEmail } },
      });
      expect((await detail(pinos, admin.id)).self).toBe(true);
      const { body } = await assign(pinos, admin.id, {
        role: 'OPERADOR',
      }).expect(403);
      expect(body.code).toBe('SELF_MANAGEMENT_FORBIDDEN');
      await http()
        .patch(`${API}/tenant/members/${admin.id}/status`)
        .set(bearer(pinos))
        .send({ status: 'SUSPENDED', reason: 'prueba' })
        .expect(403);
    });

    it('filtra por roles vigentes: cualquiera o todos (RF-10)', async () => {
      const list = async (query: string) =>
        (
          (
            await http()
              .get(`${API}/tenant/members?${query}`)
              .set(bearer(pinos))
              .expect(200)
          ).body as { items: { id: string }[] }
        ).items.map(({ id }) => id);
      expect(await list('roles=CONTADOR,OPERADOR&match=all')).toEqual([
        carolinaPinos.id,
      ]);
      expect(await list('roles=CONTADOR,ADMINISTRADOR&match=all')).toEqual([]);
      expect(await list('roles=CONTADOR,ADMINISTRADOR&match=any')).toHaveLength(
        2,
      );
    });
  });

  describe('capacidades efectivas', () => {
    let carolina: string;

    beforeAll(async () => {
      await activatePerson(CAROLINA.email);
      // La semilla da capacidades al CONTADOR (flujo IPA): aquí se parte de cero.
      await setRoleCapabilities('CONTADOR', []);
      await setRoleCapabilities('OPERADOR', []);
      carolina = await personSession(pinosId);
    });

    afterAll(async () => {
      await setRoleCapabilities('CONTADOR', []);
      await setRoleCapabilities('OPERADOR', []);
    });

    it('un rol sin capacidades no da acceso a ningún módulo', async () => {
      const { roles, capabilities } = await current(carolina);
      expect(roles.sort()).toEqual(['CONTADOR', 'OPERADOR']);
      expect(capabilities).toEqual([]);
      const { body } = await http()
        .get(`${API}/tenant/census`)
        .set(bearer(carolina))
        .expect(403);
      expect(body.code).toBe('CAPABILITY_DENIED');
    });

    it('la unión de las capacidades de sus roles aplica en la siguiente petición (CA-06)', async () => {
      await setRoleCapabilities('CONTADOR', [
        await capabilityId('census.view'),
      ]);
      await setRoleCapabilities('OPERADOR', [
        await capabilityId('properties.view'),
      ]);
      expect((await current(carolina)).capabilities.sort()).toEqual([
        'census.view',
        'properties.view',
      ]);
      await http()
        .get(`${API}/tenant/census`)
        .set(bearer(carolina))
        .expect(200);
      await http()
        .get(`${API}/tenant/properties`)
        .set(bearer(carolina))
        .expect(200);
      await http()
        .post(`${API}/tenant/members/${carolinaPinos.id}/roles`)
        .set(bearer(carolina))
        .send({ role: 'OPERADOR' })
        .expect(403);
    });

    it('revocar un rol retira sus capacidades de inmediato y conserva los demás (CA-03)', async () => {
      const operador = activeAssignment(carolinaPinos, 'OPERADOR');
      const { body } = await http()
        .post(`${API}/tenant/role-assignments/${operador.id}/revoke`)
        .set(bearer(pinos))
        .send({ reason: 'Terminó el apoyo operativo' })
        .expect(200);
      const revoked = (body as MemberDetailBody).assignments.find(
        ({ id }) => id === operador.id,
      )!;
      expect(revoked).toMatchObject({
        status: 'REVOKED',
        revocationReason: 'Terminó el apoyo operativo',
      });
      await http()
        .get(`${API}/tenant/properties`)
        .set(bearer(carolina))
        .expect(403);
      await http()
        .get(`${API}/tenant/census`)
        .set(bearer(carolina))
        .expect(200);
    });

    it('una asignación vencida deja de otorgar capacidades y queda en el historial (CA-08)', async () => {
      const contador = activeAssignment(carolinaPinos, 'CONTADOR');
      await dataSource.query(
        `UPDATE membership_roles SET starts_on = $2, ends_on = $3 WHERE id = $1`,
        [contador.id, daysFromToday(-30), daysFromToday(-1)],
      );
      await http()
        .get(`${API}/tenant/census`)
        .set(bearer(carolina))
        .expect(403);
      const member = await detail(pinos, carolinaPinos.id);
      expect(
        member.assignments.find(({ id }) => id === contador.id),
      ).toMatchObject({
        status: 'EXPIRED',
        endsOn: daysFromToday(-1),
      });
      await dataSource.query(
        `UPDATE membership_roles SET ends_on = NULL WHERE id = $1`,
        [contador.id],
      );
    });

    it('suspender la membresía corta el acceso y reactivarla lo devuelve', async () => {
      const changeStatus = (status: string) =>
        http()
          .patch(`${API}/tenant/members/${carolinaPinos.id}/status`)
          .set(bearer(pinos))
          .send({ status, reason: 'Revisión del contrato' })
          .expect(200);
      await changeStatus('SUSPENDED');
      const { body } = await http()
        .get(`${API}/tenant/census`)
        .set(bearer(carolina))
        .expect(403);
      expect(body.code).toBe('MEMBERSHIP_INACTIVE');
      await changeStatus('ACTIVE');
      await http()
        .get(`${API}/tenant/census`)
        .set(bearer(carolina))
        .expect(200);
    });
  });

  describe('varios conjuntos', () => {
    it('la misma persona en otro conjunto comparte usuario y no capacidades (CA-02, CA-04, CA-10)', async () => {
      await setRoleCapabilities('CONTADOR', [
        await capabilityId('census.view'),
      ]);
      await setRoleCapabilities('PROVEEDOR', [
        await capabilityId('assemblies.view'),
      ]);
      const { body } = await link(robles, {
        ...CAROLINA,
        role: 'PROVEEDOR',
        counterpartyType: 'COMPANY',
        counterpartyName: 'Contables SAS',
        contractSubject: 'Auditoría externa',
      }).expect(201);
      carolinaRobles = body as MemberDetailBody;
      expect(carolinaRobles.userId).toBe(carolinaPinos.userId);
      expect(
        await dataSource.getRepository(User).countBy({ email: CAROLINA.email }),
      ).toBe(1);
      await activatePerson(CAROLINA.email);

      const inPinos = await current(await personSession(pinosId));
      const inRobles = await current(await personSession(roblesId));
      expect(inPinos).toMatchObject({
        roles: ['CONTADOR'],
        capabilities: ['census.view'],
      });
      expect(inRobles).toMatchObject({
        roles: ['PROVEEDOR'],
        capabilities: ['assemblies.view'],
      });

      await setRoleCapabilities('CONTADOR', []);
      await setRoleCapabilities('PROVEEDOR', []);
    });

    it('un conjunto no ve ni modifica personas ni asignaciones de otro (CA-05)', async () => {
      await http()
        .get(`${API}/tenant/members/${carolinaPinos.id}`)
        .set(bearer(robles))
        .expect(404);
      await assign(robles, carolinaPinos.id, { role: 'OPERADOR' }).expect(404);
      const contador = activeAssignment(carolinaPinos, 'CONTADOR');
      await http()
        .post(`${API}/tenant/role-assignments/${contador.id}/revoke`)
        .set(bearer(robles))
        .send({ reason: 'intento cruzado' })
        .expect(404);
    });
  });

  describe('apoderados', () => {
    let owner: string;
    let authorizationId: string;
    let attorney: string;

    beforeAll(async () => {
      const { body } = await http()
        .post(`${API}/tenant/properties/${units.get('1-101')}/occupants`)
        .set(bearer(pinos))
        .send({
          firstName: 'Pedro',
          lastName: 'Lara',
          email: 'pedro@pinos.test',
          relation: 'OWNER',
        })
        .expect(201);
      owner = (body as { id: string }).id;
    });

    const verify = (scope: string, propertyKey = '1-101') =>
      http()
        .post(`${API}/tenant/proxy-authorizations/verify`)
        .set(bearer(pinos))
        .send({
          attorneyMembershipId: attorney,
          propertyId: units.get(propertyKey),
          scope,
        });

    it('registrar una autorización otorga el rol APODERADO con su vigencia', async () => {
      const { body } = await http()
        .post(`${API}/tenant/proxy-authorizations`)
        .set(bearer(pinos))
        .field('ownerOccupantId', owner)
        .field('attorneyEmail', 'apoderada@pinos.test')
        .field('attorneyFirstName', 'Lucía')
        .field('attorneyLastName', 'Vargas')
        .field('scope', 'ASSEMBLY_REPRESENTATION')
        .field('validFrom', todayInColombia())
        .field('validUntil', daysFromToday(30))
        .attach('file', PDF, {
          filename: 'poder.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      authorizationId = body.id as string;
      attorney = body.attorney.membershipId as string;

      const member = await detail(pinos, attorney);
      expect(activeAssignment(member, 'APODERADO').endsOn).toBe(
        daysFromToday(30),
      );
      expect(member.complements.proxyAuthorizations).toHaveLength(1);
    });

    it('solo autoriza el inmueble y el alcance otorgados (CA-09)', async () => {
      await verify('ASSEMBLY_REPRESENTATION').expect(200);
      const otherScope = await verify('ADMINISTRATIVE_PROCEDURES').expect(403);
      expect(otherScope.body.code).toBe('PROXY_AUTHORIZATION_DENIED');
      await verify('ASSEMBLY_REPRESENTATION', '1-102').expect(403);
    });

    it('revocar la última autorización revoca el rol y niega la representación', async () => {
      await http()
        .post(`${API}/tenant/proxy-authorizations/${authorizationId}/revoke`)
        .set(bearer(pinos))
        .send({ reason: 'El propietario retiró el poder' })
        .expect(200);
      await verify('ASSEMBLY_REPRESENTATION').expect(403);
      const member = await detail(pinos, attorney);
      expect(member.roles).not.toContain('APODERADO');
      expect(
        member.assignments.find(({ role }) => role === 'APODERADO')?.status,
      ).toBe('REVOKED');
    });
  });

  describe('roles simultáneos y periodos', () => {
    it('el administrador también puede ser propietario y residente (CA-01)', async () => {
      const admin = {
        email: PINOS.administratorEmail,
        firstName: 'Admin',
        lastName: 'Pinos',
      };
      await http()
        .patch(`${API}/tenant/properties/${units.get('1-102')}`)
        .set(bearer(pinos))
        .send({ occupancy: 'LEASED' })
        .expect(200);
      await http()
        .post(`${API}/tenant/properties/${units.get('1-101')}/occupants`)
        .set(bearer(pinos))
        .send({ ...admin, relation: 'OWNER' })
        .expect(201);
      await http()
        .post(`${API}/tenant/properties/${units.get('1-102')}/occupants`)
        .set(bearer(pinos))
        .send({ ...admin, relation: 'LESSEE' })
        .expect(201);
      expect((await current(pinos)).roles.sort()).toEqual([
        'ADMINISTRADOR',
        'PROPIETARIO',
        'RESIDENTE',
      ]);
    });

    it('un poder vencido no autoriza la representación', async () => {
      const [owner] = await dataSource.query<{ id: string }[]>(
        `SELECT o.id FROM property_occupants o JOIN memberships m ON m.id = o.membership_id JOIN users u ON u.id = m.user_id WHERE u.email = 'pedro@pinos.test'`,
      );
      const { body } = await http()
        .post(`${API}/tenant/proxy-authorizations`)
        .set(bearer(pinos))
        .field('ownerOccupantId', owner.id)
        .field('attorneyEmail', 'vencido@pinos.test')
        .field('attorneyFirstName', 'Mario')
        .field('attorneyLastName', 'Soto')
        .field('scope', 'GENERAL')
        .field('validFrom', todayInColombia())
        .field('validUntil', daysFromToday(5))
        .attach('file', PDF, {
          filename: 'poder.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      const verify = () =>
        http()
          .post(`${API}/tenant/proxy-authorizations/verify`)
          .set(bearer(pinos))
          .send({
            attorneyMembershipId: body.attorney.membershipId,
            propertyId: units.get('1-101'),
            scope: 'ASSEMBLY_REPRESENTATION',
          });
      await verify().expect(200);
      await dataSource.query(
        `UPDATE proxy_authorizations SET valid_from = $2, valid_until = $3 WHERE id = $1`,
        [body.id, daysFromToday(-20), daysFromToday(-1)],
      );
      expect((await verify().expect(403)).body.code).toBe(
        'PROXY_AUTHORIZATION_DENIED',
      );
    });

    it('aceptar el consejo otorga el rol y termina con su periodo', async () => {
      const [owner] = await dataSource.query<
        { id: string; membershipId: string }[]
      >(
        `SELECT o.id, o.membership_id AS "membershipId" FROM property_occupants o JOIN memberships m ON m.id = o.membership_id JOIN users u ON u.id = m.user_id WHERE u.email = 'pedro@pinos.test'`,
      );
      const sent = email.sent.length;
      await http()
        .post(`${API}/tenant/council`)
        .set(bearer(pinos))
        .send({
          occupantId: owner.id,
          role: 'MIEMBRO',
          termEndsOn: daysFromToday(30),
        })
        .expect(201);
      await email.waitForSent(sent + 1);
      await http()
        .post(`${API}/council/acceptance/accept`)
        .send({ token: email.lastTokenFor('pedro@pinos.test') })
        .expect(200);

      const seated = await detail(pinos, owner.membershipId);
      const council = activeAssignment(seated, 'CONSEJO_ADMINISTRACION');
      expect(council.endsOn).toBe(daysFromToday(30));

      await dataSource.query(
        `UPDATE membership_roles SET starts_on = $2, ends_on = $3 WHERE id = $1`,
        [council.id, daysFromToday(-60), daysFromToday(-1)],
      );
      const after = await detail(pinos, owner.membershipId);
      expect(after.roles).not.toContain('CONSEJO_ADMINISTRACION');
      expect(after.roles).toContain('PROPIETARIO');
    });
  });

  it('cada cambio de rol queda auditado con su conjunto', async () => {
    const logs = await dataSource.getRepository(AuditLog).findBy({
      tenantId: pinosId,
      action: AuditAction.RoleRevoked,
    });
    expect(logs.length).toBeGreaterThanOrEqual(2);
    for (const log of logs) {
      expect(log.newValues).toMatchObject({ reason: expect.any(String) });
    }
    expect(
      await dataSource.getRepository(AuditLog).countBy({
        tenantId: pinosId,
        action: AuditAction.RoleAssigned,
      }),
    ).toBeGreaterThanOrEqual(3);
  });
});
