import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { AgentContextComposer } from '../src/modules/ai-context/agent-context/agent-context.composer';
import { ContextLayerScope } from '../src/modules/ai-context/agent-context/agent-context.types';
import { AuditAction } from '../src/modules/audit/audit-action';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type {
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const CLIENT = {
  name: 'Conjunto Contexto IA',
  taxId: '900500010-4',
  administratorEmail: 'contexto@conjunto.test',
};
const PLATFORM_PATH = `${API}/admin/context/documents`;
const MINIMUM_WAGES_PATH = `${API}/admin/context/minimum-wages`;

const LAW = {
  title: 'Ley 675 de 2001 (propiedad horizontal)',
  bytes: Buffer.from('%PDF-1.7 ley 675'),
  name: 'Ley 675 de 2001.pdf',
  type: 'application/pdf',
};

interface DocumentBody {
  id: string;
  name: string;
  fileName: string;
  url: string;
}

describe('Contexto documental del agente de IA (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let rootToken: string;
  let tenantToken: string;
  let tenantId: string;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const addPlatformDocument = (token = rootToken, document = LAW) =>
    http()
      .post(PLATFORM_PATH)
      .set(bearer(token))
      .field('name', document.title)
      .attach('file', document.bytes, {
        filename: document.name,
        contentType: document.type,
      });

  const listPlatformDocuments = async () =>
    (await http().get(PLATFORM_PATH).set(bearer(rootToken)).expect(200))
      .body as DocumentBody[];

  const storageKeyOf = async (id: string) => {
    const [{ storage_key: key }] = await dataSource.query<
      Array<{ storage_key: string }>
    >('SELECT storage_key FROM platform_documents WHERE id = $1', [id]);
    return key;
  };

  beforeAll(async () => {
    ({ app, dataSource, email, storage } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    rootToken = (await http().post(`${API}/auth/login`).send(ROOT).expect(200))
      .body.tokens.accessToken as string;

    const created = await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', CLIENT.name)
      .field('taxId', CLIENT.taxId)
      .field('administratorEmail', CLIENT.administratorEmail)
      .expect(201);
    tenantId = created.body.client.id as string;
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(CLIENT.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    tenantToken = (
      await http()
        .post(`${API}/auth/login/administrator`)
        .send({ nit: CLIENT.taxId, password: ADMIN_PASSWORD })
        .expect(200)
    ).body.tokens.accessToken as string;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('contexto global de ZEWA (SUPERADMIN)', () => {
    it('agrega documentos nombrados, privados y fuera de la carpeta de cualquier conjunto', async () => {
      const { body } = await addPlatformDocument().expect(201);

      expect(body).toMatchObject({ name: LAW.title, fileName: LAW.name });
      const key = await storageKeyOf(body.id as string);
      expect(key).toMatch(/^platform\/documents\//);
      expect(storage.objects.get(key)?.visibility).toBe('private');
      expect(body.url).toMatch(/^https:\/\/signed\.test\/platform\//);

      const [audit] = await dataSource.query<
        Array<{ tenant_id: string | null; new_values: object }>
      >(
        `SELECT tenant_id, new_values FROM audit_logs WHERE action = 'PLATFORM_DOCUMENT_ADDED' AND entity_id = $1`,
        [body.id],
      );
      expect(audit.tenant_id).toBeNull();
      expect(audit.new_values).toMatchObject({ name: LAW.title });
    });

    it('admite varios documentos y los lista en orden de carga', async () => {
      await addPlatformDocument(rootToken, {
        title: 'Decreto reglamentario',
        bytes: Buffer.from('%PDF-1.7 decreto'),
        name: 'decreto.pdf',
        type: 'application/pdf',
      }).expect(201);

      expect((await listPlatformDocuments()).map(({ name }) => name)).toEqual([
        LAW.title,
        'Decreto reglamentario',
      ]);
    });

    it('renombra y reemplaza el archivo; el anterior se borra', async () => {
      const [law] = await listPlatformDocuments();
      const previousKey = await storageKeyOf(law.id);

      const { body } = await http()
        .patch(`${PLATFORM_PATH}/${law.id}`)
        .set(bearer(rootToken))
        .field('name', 'Ley 675 de 2001 (compilada)')
        .attach('file', Buffer.from('%PDF-1.7 compilada'), {
          filename: 'ley-675-compilada.pdf',
          contentType: 'application/pdf',
        })
        .expect(200);

      expect(body).toMatchObject({
        id: law.id,
        name: 'Ley 675 de 2001 (compilada)',
        fileName: 'ley-675-compilada.pdf',
      });
      expect(storage.objects.has(previousKey)).toBe(false);
      expect(storage.objects.has(await storageKeyOf(law.id))).toBe(true);
    });

    it('elimina un documento y su archivo', async () => {
      const [, decree] = await listPlatformDocuments();
      const key = await storageKeyOf(decree.id);

      await http()
        .delete(`${PLATFORM_PATH}/${decree.id}`)
        .set(bearer(rootToken))
        .expect(204);

      expect(storage.objects.has(key)).toBe(false);
      expect(await listPlatformDocuments()).toHaveLength(1);
      await http()
        .delete(`${PLATFORM_PATH}/${decree.id}`)
        .set(bearer(rootToken))
        .expect(404);
    });

    it('exige nombre y archivo al agregar', async () => {
      const { body } = await http()
        .post(PLATFORM_PATH)
        .set(bearer(rootToken))
        .field('name', 'Sin archivo')
        .expect(400);
      expect(body.message).toBe('Adjunta el documento.');
    });
  });

  describe('salario mínimo (SMMLV) por año', () => {
    const setMinimumWage = (
      year: number | string,
      amount: unknown,
      token = rootToken,
    ) =>
      http()
        .put(`${MINIMUM_WAGES_PATH}/${year}`)
        .set(bearer(token))
        .send({ amount });

    const auditOf = (action: AuditAction) =>
      dataSource
        .getRepository(AuditLog)
        .find({ where: { action }, order: { createdAt: 'ASC' } });

    it('registra, corrige y lista el SMMLV por año, auditado sin conjunto', async () => {
      await setMinimumWage(2026, 1_750_905).expect(200);
      await setMinimumWage(2027, 1_900_000).expect(200);
      const { body } = await setMinimumWage(2027, 1_905_000).expect(200);
      expect(body).toMatchObject({ year: 2027, amount: 1_905_000 });
      await setMinimumWage(2027, 1_905_000).expect(200);

      const list = await http()
        .get(MINIMUM_WAGES_PATH)
        .set(bearer(rootToken))
        .expect(200);
      expect(
        (list.body as Array<{ year: number; amount: number }>).map(
          ({ year, amount }) => ({ year, amount }),
        ),
      ).toEqual([
        { year: 2027, amount: 1_905_000 },
        { year: 2026, amount: 1_750_905 },
      ]);

      const audits = await auditOf(AuditAction.MinimumWageSet);
      expect(audits).toHaveLength(3);
      expect(audits[2]).toMatchObject({
        tenantId: null,
        entityId: '2027',
        previousValues: { amount: 1_900_000 },
        newValues: { year: 2027, amount: 1_905_000 },
      });
    });

    it('valida el año y el monto', async () => {
      await setMinimumWage(1999, 1_000_000).expect(400);
      await setMinimumWage('dos-mil', 1_000_000).expect(400);
      await setMinimumWage(2028, 0).expect(400);
      await setMinimumWage(2028, 1_000_000.5).expect(400);
      await setMinimumWage(2028, '1000000').expect(400);
    });

    it('elimina el valor de un año (404 si no existe)', async () => {
      await setMinimumWage(2030, 2_000_000).expect(200);
      await http()
        .delete(`${MINIMUM_WAGES_PATH}/2030`)
        .set(bearer(rootToken))
        .expect(204);
      await http()
        .delete(`${MINIMUM_WAGES_PATH}/2030`)
        .set(bearer(rootToken))
        .expect(404);
      const [removed] = await auditOf(AuditAction.MinimumWageRemoved);
      expect(removed).toMatchObject({
        tenantId: null,
        previousValues: { year: 2030, amount: 2_000_000 },
      });
    });

    it('una sesión del conjunto no lo administra', async () => {
      await http().get(MINIMUM_WAGES_PATH).set(bearer(tenantToken)).expect(403);
      await setMinimumWage(2029, 2_000_000, tenantToken).expect(403);
    });
  });

  describe('autorización', () => {
    it('una sesión del conjunto no administra el contexto global', async () => {
      const [law] = await listPlatformDocuments();

      await http().get(PLATFORM_PATH).set(bearer(tenantToken)).expect(403);
      await addPlatformDocument(tenantToken).expect(403);
      await http()
        .patch(`${PLATFORM_PATH}/${law.id}`)
        .set(bearer(tenantToken))
        .field('name', 'Intento')
        .expect(403);
      await http()
        .delete(`${PLATFORM_PATH}/${law.id}`)
        .set(bearer(tenantToken))
        .expect(403);
    });

    it('el administrador del conjunto consulta el contexto global en solo lectura', async () => {
      const { body } = await http()
        .get(`${API}/tenant/platform-documents`)
        .set(bearer(tenantToken))
        .expect(200);

      expect(body).toEqual([
        expect.objectContaining({ name: 'Ley 675 de 2001 (compilada)' }),
      ]);
    });

    it('la sesión global no usa el endpoint del conjunto', async () => {
      await http()
        .get(`${API}/tenant/platform-documents`)
        .set(bearer(rootToken))
        .expect(403);
    });
  });

  describe('composición del contexto', () => {
    it('une el contexto de ZEWA y el del conjunto, de lo general a lo específico', async () => {
      await http()
        .post(`${API}/tenant/documents`)
        .set(bearer(tenantToken))
        .field('name', 'Reglamento de propiedad horizontal')
        .attach('file', Buffer.from('%PDF-1.7 reglamento'), {
          filename: 'reglamento.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);

      const { layers } = await app
        .get(AgentContextComposer)
        .compose({ tenantId });

      expect(
        layers.map(({ scope, documents }) => [
          scope,
          documents.map(({ name }) => name),
        ]),
      ).toEqual([
        [ContextLayerScope.Platform, ['Ley 675 de 2001 (compilada)']],
        [ContextLayerScope.Tenant, ['Reglamento de propiedad horizontal']],
      ]);
      await expect(layers[1].documents[0].read()).resolves.toEqual(
        Buffer.from('%PDF-1.7 reglamento'),
      );
    });
  });
});
