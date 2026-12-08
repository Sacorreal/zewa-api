import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import {
  ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  SANCTION_FLOW_ROLE_GRANTS,
} from '../src/migrations/1797500000000-SanctionFlow';
import { AuditAction } from '../src/modules/audit/audit-action';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type { InMemoryEmailProvider } from './utils/fakes';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
};

interface RoleBody {
  code: string;
  name: string;
  isActive: boolean;
  capabilityCount: number;
  activeAssignments: number;
  capabilityIds: string[];
}
interface CapabilityBody {
  id: string;
  key: string;
  isSystem: boolean;
  roles: string[];
}

describe('Catálogo global de roles y capacidades (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let rootToken: string;
  let administrator: string;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const asRoot = {
    get: (path: string) => http().get(`${API}${path}`).set(bearer(rootToken)),
    post: (path: string, body: object) =>
      http().post(`${API}${path}`).set(bearer(rootToken)).send(body),
    patch: (path: string, body: object) =>
      http().patch(`${API}${path}`).set(bearer(rootToken)).send(body),
    put: (path: string, body: object) =>
      http().put(`${API}${path}`).set(bearer(rootToken)).send(body),
    delete: (path: string) =>
      http().delete(`${API}${path}`).set(bearer(rootToken)),
  };

  const capabilities = async (query = '') =>
    (await asRoot.get(`/admin/capabilities${query}`).expect(200))
      .body as CapabilityBody[];

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', PINOS.name)
      .field('taxId', PINOS.taxId)
      .field('administratorEmail', PINOS.administratorEmail)
      .expect(201);
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(PINOS.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    const { body: session } = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit: PINOS.taxId, password: ADMIN_PASSWORD })
      .expect(200);
    administrator = session.tokens.accessToken as string;
  });

  afterAll(async () => {
    await app.close();
  });

  it('lista los diez roles con sus capacidades y asignaciones vigentes', async () => {
    const { body } = await asRoot.get('/admin/roles').expect(200);
    const roles = body as RoleBody[];
    expect(roles).toHaveLength(10);
    const admin = roles.find(({ code }) => code === 'ADMINISTRADOR')!;
    expect(admin.activeAssignments).toBe(1);
    // El administrador tiene todas las de sistema salvo las del Consejo y el contador.
    expect(admin.capabilityCount).toBe(
      (await capabilities()).filter(({ isSystem }) => isSystem).length -
        ADMINISTRATOR_EXCLUDED_CAPABILITIES.length,
    );
    expect(roles.find(({ code }) => code === 'CONTADOR')!.capabilityCount).toBe(
      SANCTION_FLOW_ROLE_GRANTS.CONTADOR.length,
    );
    expect(roles.find(({ code }) => code === 'OPERADOR')!.capabilityCount).toBe(
      0,
    );
  });

  it('solo el SUPERADMIN entra al catálogo', async () => {
    await http()
      .get(`${API}/admin/roles`)
      .set(bearer(administrator))
      .expect(403);
    await http()
      .get(`${API}/admin/capabilities`)
      .set(bearer(administrator))
      .expect(403);
  });

  it('edita el nombre de un rol y no permite desactivar al administrador', async () => {
    const { body } = await asRoot
      .patch('/admin/roles/OPERADOR', { name: 'Operador de portería' })
      .expect(200);
    expect((body as RoleBody).name).toBe('Operador de portería');
    await asRoot
      .patch('/admin/roles/ADMINISTRADOR', { isActive: false })
      .expect(409);
    await asRoot.get('/admin/roles/NO_EXISTE').expect(404);
  });

  it('quitar capacidades al administrador surte efecto en su siguiente petición', async () => {
    const { body } = await asRoot.get('/admin/roles/ADMINISTRADOR').expect(200);
    const original = (body as RoleBody).capabilityIds;
    const assemblies = await capabilities('?search=assemblies.');
    const withdrawn = new Set(assemblies.map(({ id }) => id));

    await http()
      .get(`${API}/tenant/assemblies`)
      .set(bearer(administrator))
      .expect(200);
    await asRoot
      .put('/admin/roles/ADMINISTRADOR/capabilities', {
        capabilityIds: original.filter((id) => !withdrawn.has(id)),
      })
      .expect(200);
    const denied = await http()
      .get(`${API}/tenant/assemblies`)
      .set(bearer(administrator))
      .expect(403);
    expect(denied.body.code).toBe('CAPABILITY_DENIED');

    await asRoot
      .put('/admin/roles/ADMINISTRADOR/capabilities', {
        capabilityIds: original,
      })
      .expect(200);
    await http()
      .get(`${API}/tenant/assemblies`)
      .set(bearer(administrator))
      .expect(200);

    const audit = await dataSource.getRepository(AuditLog).findBy({
      action: AuditAction.RoleCapabilitiesChanged,
      entityId: 'ADMINISTRADOR',
    });
    expect(audit.map(({ newValues }) => newValues)).toEqual(
      expect.arrayContaining([
        { added: [], removed: ['assemblies.manage', 'assemblies.view'] },
        { added: ['assemblies.manage', 'assemblies.view'], removed: [] },
      ]),
    );
    expect(audit.every(({ tenantId }) => tenantId === null)).toBe(true);
  });

  it('desactivar y reactivar un rol conserva sus capacidades', async () => {
    const [censusView] = await capabilities('?search=census.view');
    await asRoot
      .put('/admin/roles/CONTADOR/capabilities', {
        capabilityIds: [censusView.id],
      })
      .expect(200);
    await asRoot
      .patch('/admin/roles/CONTADOR', { isActive: false })
      .expect(200);
    const [after] = await capabilities('?search=census.view');
    expect(after.roles).toEqual(
      expect.arrayContaining(['ADMINISTRADOR', 'CONTADOR']),
    );
    await asRoot.patch('/admin/roles/CONTADOR', { isActive: true }).expect(200);
    await asRoot
      .put('/admin/roles/CONTADOR/capabilities', { capabilityIds: [] })
      .expect(200);
  });

  describe('capacidades personalizadas', () => {
    let custom: CapabilityBody;

    it('crea una capacidad y rechaza claves repetidas o mal formadas', async () => {
      const { body } = await asRoot
        .post('/admin/capabilities', {
          key: 'finanzas.reportes.view',
          domain: 'finanzas',
          name: 'Ver reportes financieros',
        })
        .expect(201);
      custom = body as CapabilityBody;
      expect(custom.isSystem).toBe(false);

      await asRoot
        .post('/admin/capabilities', {
          key: 'finanzas.reportes.view',
          domain: 'finanzas',
          name: 'Repetida',
        })
        .expect(409);
      await asRoot
        .post('/admin/capabilities', {
          key: 'Finanzas Reportes',
          domain: 'finanzas',
          name: 'Mal formada',
        })
        .expect(400);
    });

    it('se asigna a un rol y al eliminarla desaparece de él', async () => {
      await asRoot
        .put('/admin/roles/CONTADOR/capabilities', {
          capabilityIds: [custom.id],
        })
        .expect(200);
      await asRoot
        .patch(`/admin/capabilities/${custom.id}`, {
          key: 'finanzas.informes.view',
        })
        .expect(200);
      await asRoot.delete(`/admin/capabilities/${custom.id}`).expect(204);
      const { body } = await asRoot.get('/admin/roles/CONTADOR').expect(200);
      expect((body as RoleBody).capabilityIds).toEqual([]);
    });

    it('las capacidades de sistema no se eliminan ni cambian de clave', async () => {
      const [system] = await capabilities('?search=census.manage');
      await asRoot.delete(`/admin/capabilities/${system.id}`).expect(409);
      await asRoot
        .patch(`/admin/capabilities/${system.id}`, { key: 'census.editar' })
        .expect(409);
      const { body } = await asRoot
        .patch(`/admin/capabilities/${system.id}`, {
          name: 'Gestionar el censo',
        })
        .expect(200);
      expect((body as CapabilityBody).key).toBe('census.manage');
    });
  });
});
