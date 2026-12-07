import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { AuditAction } from '../src/modules/audit/audit-action';
import { sanctionYear } from '../src/modules/sanction-processes/sanction-process-code';
import { MembershipRoleName } from '../src/modules/users/entities/membership-role.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type { InMemoryEmailProvider } from './utils/fakes';
import { createTestApp } from './utils/test-app';
import type { StructureBody } from './utils/structure';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const RESIDENT = {
  email: 'residente@zewa.test',
  password: 'clave-residente-1',
};
const YEAR = sanctionYear();

interface ClientSpec {
  name: string;
  taxId: string;
  administratorEmail: string;
  code?: string;
}

const PINOS: ClientSpec = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
  code: 'ndp',
};
const ROBLES: ClientSpec = {
  name: 'Conjunto Los Robles',
  taxId: '800197268-4',
  administratorEmail: 'admin@robles.test',
  code: 'ROB',
};
/** Conjunto registrado sin sigla (como los anteriores a esta versión). */
const CEDROS: ClientSpec = {
  name: 'Conjunto Los Cedros',
  taxId: '860.002.964-4',
  administratorEmail: 'admin@cedros.test',
};

interface ProcessBody {
  id: string;
  code: string;
  type: string;
  year: number;
  number: number;
  status: string;
  property: { id: string; section: string; unit: string };
}

interface NumberingBody {
  type: string;
  year: number;
  lastNumber: number;
  nextNumber: number;
}

describe('Procesos sancionatorios (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let rootToken: string;
  const clientIds: Record<'pinos' | 'robles' | 'cedros', string> = {
    pinos: '',
    robles: '',
    cedros: '',
  };
  const tokens: Record<'pinos' | 'robles' | 'cedros' | 'resident', string> = {
    pinos: '',
    robles: '',
    cedros: '',
    resident: '',
  };
  /** `<clave>:torre-apartamento` → id del inmueble. */
  const unitIds = new Map<string, string>();

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const createActiveClient = async (client: ClientSpec, structure: string) => {
    const call = http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail);
    if (client.code) void call.field('code', client.code);
    const { body } = await call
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
    return (body as { client: { id: string } }).client.id;
  };

  const administratorToken = async (nit: string) => {
    const { body } = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit, password: ADMIN_PASSWORD })
      .expect(200);
    return body.tokens.accessToken as string;
  };

  const loadStructure = async (key: keyof typeof tokens) => {
    const { body } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(tokens[key]))
      .expect(200);
    for (const { section, units } of (body as StructureBody).sections) {
      for (const { id, unit } of units) {
        unitIds.set(`${key}:${section}-${unit}`, id);
      }
    }
  };

  const seedResident = async (tenantId: string) => {
    const users = dataSource.getRepository(User);
    const user = await users.save(
      users.create({
        email: RESIDENT.email,
        passwordHash: await new PasswordHasher().hash(RESIDENT.password),
        status: UserStatus.Active,
      }),
    );
    const memberships = dataSource.getRepository(Membership);
    await memberships.save(
      memberships.create({
        userId: user.id,
        tenantId,
        status: MembershipStatus.Active,
        roles: [{ role: MembershipRoleName.Residente }],
      }),
    );
  };

  const postProcess = (token: string, type: string, propertyId: string) =>
    http()
      .post(`${API}/tenant/sanction-processes`)
      .set(bearer(token))
      .send({ type, propertyId });

  const createProcess = async (
    type: string,
    unit: string,
    key: 'pinos' | 'robles' = 'pinos',
  ) =>
    (
      await postProcess(
        tokens[key],
        type,
        unitIds.get(`${key}:${unit}`)!,
      ).expect(201)
    ).body as ProcessBody;

  const configure = (type: string, nextNumber: number, token = tokens.pinos) =>
    http()
      .put(`${API}/tenant/sanction-processes/numbering/${type}`)
      .set(bearer(token))
      .send({ nextNumber });

  const numbering = async (token = tokens.pinos) =>
    (
      await http()
        .get(`${API}/tenant/sanction-processes/numbering`)
        .set(bearer(token))
        .expect(200)
    ).body as NumberingBody[];

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    clientIds.pinos = await createActiveClient(
      PINOS,
      '2;1301\n1;205\n2;303\n2;302',
    );
    clientIds.robles = await createActiveClient(ROBLES, '1;101');
    clientIds.cedros = await createActiveClient(CEDROS, '1;101');
    tokens.pinos = await administratorToken(PINOS.taxId);
    tokens.robles = await administratorToken(ROBLES.taxId);
    tokens.cedros = await administratorToken(CEDROS.taxId);
    await loadStructure('pinos');
    await loadStructure('robles');
    await loadStructure('cedros');

    await seedResident(clientIds.pinos);
    const resident = await http()
      .post(`${API}/auth/login/resident`)
      .send(RESIDENT)
      .expect(200);
    tokens.resident = resident.body.tokens.accessToken as string;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('sigla del conjunto', () => {
    it('se guarda en mayúsculas y se expone al conjunto', async () => {
      const { body } = await http()
        .get(`${API}/tenant/current`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(body.code).toBe('NDP');
    });

    it('rechaza una sigla repetida o con formato inválido', async () => {
      await http()
        .patch(`${API}/admin/clients/${clientIds.cedros}`)
        .set(bearer(rootToken))
        .send({ code: 'rob' })
        .expect(409);
      await http()
        .patch(`${API}/admin/clients/${clientIds.cedros}`)
        .set(bearer(rootToken))
        .send({ code: 'CE-D' })
        .expect(400);
    });
  });

  describe('numeración', () => {
    it('asigna consecutivos independientes por tipo con el código completo', async () => {
      const first = await createProcess('PSC', '2-1301');
      const second = await createProcess('PSC', '1-205');
      const ipa = await createProcess('IPA', '2-303');

      expect(first).toMatchObject({
        code: `NDP-PSC-21301-${YEAR}-1`,
        type: 'PSC',
        year: YEAR,
        number: 1,
        status: 'OPEN',
        property: { section: '2', unit: '1301' },
      });
      expect(second.code).toBe(`NDP-PSC-1205-${YEAR}-2`);
      expect(ipa.code).toBe(`NDP-IPA-2303-${YEAR}-1`);

      const robles = await createProcess('PSC', '1-101', 'robles');
      expect(robles.code).toBe(`ROB-PSC-1101-${YEAR}-1`);

      const audit = await dataSource.getRepository(AuditLog).findOneByOrFail({
        entityId: first.id,
      });
      expect(audit.action).toBe('SANCTION_PROCESS_CREATED');
    });

    it('no repite números ante solicitudes concurrentes', async () => {
      const propertyId = unitIds.get('pinos:2-302')!;
      const responses = await Promise.all(
        Array.from({ length: 8 }, () =>
          postProcess(tokens.pinos, 'IPA', propertyId),
        ),
      );
      expect(responses.map(({ status }) => status)).toEqual(Array(8).fill(201));
      const numbers = responses
        .map(({ body }) => (body as ProcessBody).number)
        .sort((a, b) => a - b);
      expect(numbers).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('reinicia cada año: el contador de otro año no afecta al actual', async () => {
      await dataSource.query(
        `INSERT INTO sanction_process_sequences (tenant_id, type, year, last_number) VALUES ($1, 'PSC', $2, 40)`,
        [clientIds.robles, YEAR - 1],
      );
      const next = await createProcess('PSC', '1-101', 'robles');
      expect(next.number).toBe(2);
    });

    it('muestra el estado del consecutivo de cada tipo', async () => {
      expect(await numbering()).toEqual([
        { type: 'PSC', year: YEAR, lastNumber: 2, nextNumber: 3 },
        { type: 'IPA', year: YEAR, lastNumber: 9, nextNumber: 10 },
      ]);
      expect(await numbering(tokens.cedros)).toEqual([
        { type: 'PSC', year: YEAR, lastNumber: 0, nextNumber: 1 },
        { type: 'IPA', year: YEAR, lastNumber: 0, nextNumber: 1 },
      ]);
    });

    it('configura el número inicial sin permitir duplicados', async () => {
      const { body } = await configure('PSC', 100).expect(200);
      expect(body).toEqual({
        type: 'PSC',
        year: YEAR,
        lastNumber: 99,
        nextNumber: 100,
      });
      const next = await createProcess('PSC', '2-302');
      expect(next.code).toBe(`NDP-PSC-2302-${YEAR}-100`);

      const { body: conflict } = await configure('PSC', 50).expect(409);
      expect(conflict.message).toContain('100');
      await configure('PSC', 100).expect(409);
      await configure('PSC', 0).expect(400);
      await configure('XYZ', 5).expect(400);

      const ipa = await numbering();
      expect(ipa[1].nextNumber).toBe(10);

      await configure('IPA', 1, tokens.cedros).expect(200);
      const audit = await dataSource.getRepository(AuditLog).findOneByOrFail({
        action: AuditAction.SanctionNumberingConfigured,
        tenantId: clientIds.cedros,
      });
      expect(audit.newValues).toEqual({
        type: 'IPA',
        year: YEAR,
        nextNumber: 1,
      });
    });

    it('conserva el código histórico aunque cambie la sigla', async () => {
      await http()
        .patch(`${API}/admin/clients/${clientIds.robles}`)
        .set(bearer(rootToken))
        .send({ code: 'ROBLES' })
        .expect(200);
      const { body } = await http()
        .get(`${API}/tenant/sanction-processes`)
        .query({ search: 'ROB-PSC' })
        .set(bearer(tokens.robles))
        .expect(200);
      expect(body.total).toBe(2);
      const next = await createProcess('IPA', '1-101', 'robles');
      expect(next.code).toBe(`ROBLES-IPA-1101-${YEAR}-1`);
    });
  });

  describe('alta', () => {
    it('exige que el conjunto tenga sigla', async () => {
      const { body } = await postProcess(
        tokens.cedros,
        'PSC',
        unitIds.get('cedros:1-101')!,
      ).expect(409);
      expect(body.message).toContain('sigla');
    });

    it('rechaza inmuebles de otro conjunto y tipos desconocidos', async () => {
      await postProcess(
        tokens.pinos,
        'PSC',
        unitIds.get('robles:1-101')!,
      ).expect(400);
      await postProcess(
        tokens.pinos,
        'OTRO',
        unitIds.get('pinos:2-302')!,
      ).expect(400);
    });
  });

  describe('listado y detalle', () => {
    it('lista con filtros y paginación', async () => {
      const { body } = await http()
        .get(`${API}/tenant/sanction-processes`)
        .query({ type: 'PSC', pageSize: 2 })
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(body.total).toBe(3);
      expect(body.items).toHaveLength(2);
      expect(
        (body.items as ProcessBody[]).every(({ type }) => type === 'PSC'),
      ).toBe(true);

      const search = await http()
        .get(`${API}/tenant/sanction-processes`)
        .query({ search: '21301' })
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(search.body.items).toHaveLength(1);
      expect(search.body.items[0].code).toBe(`NDP-PSC-21301-${YEAR}-1`);
    });

    it('consulta el detalle solo dentro del conjunto', async () => {
      const { body } = await http()
        .get(`${API}/tenant/sanction-processes`)
        .set(bearer(tokens.pinos))
        .expect(200);
      const [first] = body.items as ProcessBody[];
      await http()
        .get(`${API}/tenant/sanction-processes/${first.id}`)
        .set(bearer(tokens.pinos))
        .expect(200);
      await http()
        .get(`${API}/tenant/sanction-processes/${first.id}`)
        .set(bearer(tokens.robles))
        .expect(404);
      await http()
        .get(`${API}/tenant/sanction-processes/${randomUUID()}`)
        .set(bearer(tokens.pinos))
        .expect(404);
    });

    it('niega el acceso a residentes', async () => {
      await http()
        .get(`${API}/tenant/sanction-processes`)
        .set(bearer(tokens.resident))
        .expect(403);
      await http()
        .put(`${API}/tenant/sanction-processes/numbering/PSC`)
        .set(bearer(tokens.resident))
        .send({ nextNumber: 5 })
        .expect(403);
    });
  });

  it('los triggers de BD protegen la identificación del proceso', async () => {
    const [{ id }] = await dataSource.query<{ id: string }[]>(
      `SELECT id FROM sanction_processes LIMIT 1`,
    );
    await expect(
      dataSource.query(
        `UPDATE sanction_processes SET code = 'X' WHERE id = $1`,
        [id],
      ),
    ).rejects.toThrow('no se modifica');
    await expect(
      dataSource.query(`DELETE FROM sanction_processes WHERE id = $1`, [id]),
    ).rejects.toThrow('no se eliminan');
    await dataSource.query(
      `UPDATE sanction_processes SET status = 'CLOSED' WHERE id = $1`,
      [id],
    );
  });
});
