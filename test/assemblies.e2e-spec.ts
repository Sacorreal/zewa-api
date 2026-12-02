import type { INestApplication } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { AuditLog } from '../src/modules/audit/entities/audit-log.entity';
import { MembershipRoleName } from '../src/modules/users/entities/membership-role.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import type {
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import { createTestApp } from './utils/test-app';
import type { StructureBody } from './utils/structure';
import { randomUUID } from 'node:crypto';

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

/** Inmuebles de Los Pinos, en desorden para probar el orden natural. */
const PROPERTIES = [
  ['10', '101'],
  ['2', '201'],
  ['2', '1101'],
  ['1', '302'],
] as const;

interface DocumentBody {
  id: string;
  type: string;
  name: string;
  fileName: string;
  sizeBytes: number;
  uploadStatus: string;
  url: string | null;
}

interface ProxyBody {
  id: string;
  propertyId: string;
  section: string;
  unit: string;
  fileName: string;
  uploadStatus: string;
  url: string | null;
}

interface AssemblyBody {
  id: string;
  code: string;
  type: string;
  heldOn: string;
  status: string;
  documentCount: number;
  documents: DocumentBody[];
  proxies: ProxyBody[];
  missingRequired: string[];
}

interface FileSpec {
  type: string;
  fileName: string;
  contentType: string;
  body: Buffer;
  name?: string;
}

async function pdfWithPages(pages: number): Promise<Buffer> {
  const document = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) document.addPage();
  return Buffer.from(await document.save());
}

describe('Asambleas generales (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let rootToken: string;
  let pinosId: string;
  /** `torre-apartamento` → id del inmueble en la estructura de Los Pinos. */
  const unitIds = new Map<string, string>();
  const tokens: Record<'pinos' | 'robles' | 'resident', string> = {
    pinos: '',
    robles: '',
    resident: '',
  };

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const pdf = async (
    type: string,
    pages = 1,
    name?: string,
  ): Promise<FileSpec> => ({
    type,
    fileName: `${type.toLowerCase()}.pdf`,
    contentType: 'application/pdf',
    body: await pdfWithPages(pages),
    name,
  });

  const createActiveClient = async (
    client: typeof PINOS,
    structure: string,
  ) => {
    const { body } = await http()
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
    return (body as { client: { id: string } }).client.id;
  };

  const administratorToken = async (nit: string) => {
    const { body } = await http()
      .post(`${API}/auth/login/administrator`)
      .send({ nit, password: ADMIN_PASSWORD })
      .expect(200);
    return body.tokens.accessToken as string;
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

  const createAssembly = async (
    token = tokens.pinos,
    dto = { type: 'ORDINARY', heldOn: '2026-03-15' },
  ) =>
    (
      await http()
        .post(`${API}/tenant/assemblies`)
        .set(bearer(token))
        .send(dto)
        .expect(201)
    ).body as AssemblyBody;

  const requestUpload = (assemblyId: string, file: FileSpec) =>
    http()
      .post(`${API}/tenant/assemblies/${assemblyId}/documents`)
      .set(bearer(tokens.pinos))
      .send({
        type: file.type,
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.body.length,
        name: file.name,
      });

  const confirm = (assemblyId: string, documentId: string) =>
    http()
      .post(
        `${API}/tenant/assemblies/${assemblyId}/documents/${documentId}/confirm`,
      )
      .set(bearer(tokens.pinos));

  /** Flujo completo: pedir URL → PUT directo al storage → confirmar. */
  const upload = async (assemblyId: string, file: FileSpec) => {
    const { body: target } = await requestUpload(assemblyId, file).expect(201);
    storage.putDirect(target.uploadUrl as string, file.body, file.contentType);
    const { body } = await confirm(assemblyId, target.id as string).expect(200);
    return body as AssemblyBody;
  };

  const uploadRequired = async (assemblyId: string) => {
    await upload(assemblyId, await pdf('CONVOCATION'));
    await upload(assemblyId, await pdf('ATTENDANCE'));
    return upload(assemblyId, await pdf('MINUTES'));
  };

  const loadStructure = async () => {
    const { body } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(tokens.pinos))
      .expect(200);
    for (const { section, units } of (body as StructureBody).sections) {
      for (const { id, unit } of units) unitIds.set(`${section}-${unit}`, id);
    }
  };

  const requestProxy = (
    assemblyId: string,
    property: { section: string; unit: string },
    file: Pick<FileSpec, 'fileName' | 'contentType' | 'body'>,
  ) =>
    http()
      .post(`${API}/tenant/assemblies/${assemblyId}/proxies`)
      .set(bearer(tokens.pinos))
      .send({
        propertyId:
          unitIds.get(`${property.section}-${property.unit}`) ?? randomUUID(),
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.body.length,
      });

  const confirmProxy = (assemblyId: string, proxyId: string) =>
    http()
      .post(`${API}/tenant/assemblies/${assemblyId}/proxies/${proxyId}/confirm`)
      .set(bearer(tokens.pinos));

  /** Registra el poder de un inmueble: pedir URL → PUT → confirmar. */
  const registerProxy = async (
    assemblyId: string,
    property: { section: string; unit: string },
    pages = 1,
  ) => {
    const file = await pdf('PROXY', pages);
    const { body: target } = await requestProxy(
      assemblyId,
      property,
      file,
    ).expect(201);
    storage.putDirect(target.uploadUrl as string, file.body, file.contentType);
    const { body } = await confirmProxy(assemblyId, target.id as string).expect(
      200,
    );
    return body as AssemblyBody;
  };

  const close = (assemblyId: string) =>
    http()
      .post(`${API}/tenant/assemblies/${assemblyId}/close`)
      .set(bearer(tokens.pinos));

  beforeAll(async () => {
    ({ app, dataSource, email, storage } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    pinosId = await createActiveClient(
      PINOS,
      PROPERTIES.map((unit) => unit.join(';')).join('\n'),
    );
    await createActiveClient(ROBLES, '1;101');
    tokens.pinos = await administratorToken(PINOS.taxId);
    tokens.robles = await administratorToken(ROBLES.taxId);
    await loadStructure();

    await seedResident(pinosId);
    const resident = await http()
      .post(`${API}/auth/login/resident`)
      .send(RESIDENT)
      .expect(200);
    tokens.resident = resident.body.tokens.accessToken as string;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('registro y edición en borrador', () => {
    it('asigna códigos consecutivos por conjunto', async () => {
      const first = await createAssembly();
      const second = await createAssembly(tokens.pinos, {
        type: 'EXTRAORDINARY',
        heldOn: '2026-06-01',
      });
      const other = await createAssembly(tokens.robles);

      expect(first).toMatchObject({
        code: 'ASM-2026-001',
        status: 'DRAFT',
        documentCount: 0,
      });
      expect(first.missingRequired).toHaveLength(3);
      expect(second.code).toBe('ASM-2026-002');
      expect(other.code).toBe('ASM-2026-001');
    });

    it('valida tipo y fecha', async () => {
      await http()
        .post(`${API}/tenant/assemblies`)
        .set(bearer(tokens.pinos))
        .send({ type: 'OTRA', heldOn: '15/03/2026' })
        .expect(400);
    });

    it('edita fecha y tipo mientras está en borrador', async () => {
      const assembly = await createAssembly();
      const { body } = await http()
        .patch(`${API}/tenant/assemblies/${assembly.id}`)
        .set(bearer(tokens.pinos))
        .send({ type: 'EXTRAORDINARY', heldOn: '2026-04-20' })
        .expect(200);
      expect(body).toMatchObject({
        type: 'EXTRAORDINARY',
        heldOn: '2026-04-20',
      });
    });

    it('lista con filtros y paginación', async () => {
      const { body } = await http()
        .get(`${API}/tenant/assemblies?type=EXTRAORDINARY&pageSize=10`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(body.total).toBeGreaterThanOrEqual(2);
      expect(
        (body.items as AssemblyBody[]).every(
          ({ type }) => type === 'EXTRAORDINARY',
        ),
      ).toBe(true);

      const search = await http()
        .get(`${API}/tenant/assemblies?search=2026-001`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(
        (search.body.items as AssemblyBody[]).map(({ code }) => code),
      ).toEqual(['ASM-2026-001']);
    });
  });

  describe('carga de documentos', () => {
    it('el primer documento pasa a «en carga» y bloquea fecha y tipo', async () => {
      const assembly = await createAssembly();
      const loaded = await upload(assembly.id, await pdf('CONVOCATION'));

      expect(loaded.status).toBe('IN_PROGRESS');
      expect(loaded.documents).toEqual([
        expect.objectContaining({
          type: 'CONVOCATION',
          name: 'Convocatoria asamblea',
          uploadStatus: 'UPLOADED',
          url: expect.any(String) as string,
        }),
      ]);
      await http()
        .patch(`${API}/tenant/assemblies/${assembly.id}`)
        .set(bearer(tokens.pinos))
        .send({ type: 'EXTRAORDINARY', heldOn: '2026-05-01' })
        .expect(409);
    });

    it('rechaza un segundo acta, un poder como documento y un anexo sin nombre', async () => {
      const assembly = await createAssembly();
      await upload(assembly.id, await pdf('MINUTES'));

      await requestUpload(assembly.id, await pdf('MINUTES')).expect(409);
      await requestUpload(assembly.id, await pdf('PROXY')).expect(400);
      await requestUpload(assembly.id, await pdf('ANNEX')).expect(400);
      await requestUpload(assembly.id, await pdf('PROXIES_MERGED')).expect(400);
    });

    it('no confirma un archivo que no llegó o no coincide en tamaño', async () => {
      const assembly = await createAssembly();
      const file = await pdf('MINUTES');
      const { body: target } = await requestUpload(assembly.id, file).expect(
        201,
      );

      await confirm(assembly.id, target.id as string).expect(409);

      storage.putDirect(
        target.uploadUrl as string,
        Buffer.from('x'),
        'application/pdf',
      );
      await confirm(assembly.id, target.id as string).expect(400);
    });

    it('cancela una subida pendiente pero no un documento confirmado', async () => {
      const assembly = await createAssembly();
      const loaded = await upload(assembly.id, await pdf('CONVOCATION'));
      const { body: pending } = await requestUpload(
        assembly.id,
        await pdf('ATTENDANCE'),
      ).expect(201);

      await http()
        .delete(
          `${API}/tenant/assemblies/${assembly.id}/documents/${loaded.documents[0].id}`,
        )
        .set(bearer(tokens.pinos))
        .expect(409);
      await http()
        .delete(
          `${API}/tenant/assemblies/${assembly.id}/documents/${pending.id}`,
        )
        .set(bearer(tokens.pinos))
        .expect(204);
    });
  });

  describe('registro de poderes por inmueble', () => {
    it('registra un poder por torre y apartamento y pasa a «en carga»', async () => {
      const assembly = await createAssembly();
      const loaded = await registerProxy(assembly.id, {
        section: '2',
        unit: '201',
      });

      expect(loaded.status).toBe('IN_PROGRESS');
      expect(loaded.proxies).toEqual([
        expect.objectContaining({
          section: '2',
          unit: '201',
          uploadStatus: 'UPLOADED',
          url: expect.any(String) as string,
        }),
      ]);
      expect(loaded.documents).toEqual([]);
    });

    it('lista los poderes por torre y apartamento', async () => {
      const assembly = await createAssembly();
      for (const [section, unit] of PROPERTIES) {
        await registerProxy(assembly.id, { section, unit });
      }
      const { body } = await http()
        .get(`${API}/tenant/assemblies/${assembly.id}`)
        .set(bearer(tokens.pinos))
        .expect(200);

      expect(
        (body as AssemblyBody).proxies.map(
          ({ section, unit }) => `${section}-${unit}`,
        ),
      ).toEqual(['1-302', '2-201', '2-1101', '10-101']);
    });

    it('rechaza un inmueble fuera de la estructura, un segundo poder del mismo inmueble y un archivo que no es PDF', async () => {
      const assembly = await createAssembly();
      const file = await pdf('PROXY');
      await registerProxy(assembly.id, { section: '1', unit: '302' });

      const missing = await requestProxy(
        assembly.id,
        { section: '9', unit: '999' },
        file,
      ).expect(400);
      expect(missing.body.message).toContain('estructura del conjunto');
      await requestProxy(
        assembly.id,
        { section: '1', unit: '302' },
        file,
      ).expect(409);
      await requestProxy(
        assembly.id,
        { section: '2', unit: '201' },
        {
          fileName: 'poder.docx',
          contentType: 'application/msword',
          body: Buffer.from('word'),
        },
      ).expect(400);
    });

    it('detecta al confirmar un poder que no es un PDF legible', async () => {
      const assembly = await createAssembly();
      const fake = {
        fileName: 'poder-dañado.pdf',
        contentType: 'application/pdf',
        body: Buffer.from('no es pdf'),
      };
      const { body: target } = await requestProxy(
        assembly.id,
        { section: '2', unit: '201' },
        fake,
      ).expect(201);
      storage.putDirect(
        target.uploadUrl as string,
        fake.body,
        fake.contentType,
      );

      const { body } = await confirmProxy(
        assembly.id,
        target.id as string,
      ).expect(400);
      expect(body.message).toContain('poder-dañado.pdf');
    });

    it('un poder registrado es de solo lectura; una subida pendiente se cancela', async () => {
      const assembly = await createAssembly();
      const loaded = await registerProxy(assembly.id, {
        section: '10',
        unit: '101',
      });
      const registered = loaded.proxies[0];
      const { body: pending } = await requestProxy(
        assembly.id,
        { section: '2', unit: '201' },
        await pdf('PROXY'),
      ).expect(201);

      await http()
        .delete(
          `${API}/tenant/assemblies/${assembly.id}/proxies/${registered.id}`,
        )
        .set(bearer(tokens.pinos))
        .expect(409);
      await http()
        .delete(`${API}/tenant/assemblies/${assembly.id}/proxies/${pending.id}`)
        .set(bearer(tokens.pinos))
        .expect(204);
      await expect(
        dataSource.query(
          `UPDATE assembly_proxies SET file_name = 'otro.pdf' WHERE id = $1`,
          [registered.id],
        ),
      ).rejects.toThrow('no se puede modificar');
      await expect(
        dataSource.query(`DELETE FROM assembly_proxies WHERE id = $1`, [
          registered.id,
        ]),
      ).rejects.toThrow('no se puede eliminar');
    });

    it('un inmueble con poderes no se puede eliminar', async () => {
      const assembly = await createAssembly();
      const loaded = await registerProxy(assembly.id, {
        section: '1',
        unit: '302',
      });

      await http()
        .delete(
          `${API}/admin/clients/${pinosId}/structure/${loaded.proxies[0].propertyId}`,
        )
        .set(bearer(rootToken))
        .expect(409);
    });
  });

  describe('cierre del expediente', () => {
    it('no se cierra en borrador ni sin los obligatorios', async () => {
      const assembly = await createAssembly();
      await close(assembly.id).expect(409);

      await upload(assembly.id, await pdf('CONVOCATION'));
      const { body } = await close(assembly.id).expect(409);
      expect(body.message).toEqual(
        expect.arrayContaining([
          'Falta: Matriz listado de asistencia.',
          'Falta: Acta de asamblea.',
        ]),
      );
    });

    it('agrega los poderes unificados, conserva los individuales y queda inmutable', async () => {
      const assembly = await createAssembly();
      for (const [index, [section, unit]] of PROPERTIES.slice(0, 3).entries()) {
        await registerProxy(assembly.id, { section, unit }, index + 1);
      }
      await upload(assembly.id, await pdf('ANNEX', 1, 'Registro fotográfico'));
      const beforeClose = await uploadRequired(assembly.id);
      const { body: pending } = await requestUpload(
        assembly.id,
        await pdf('AUDIT_REPORT'),
      ).expect(201);
      const { body: pendingProxy } = await requestProxy(
        assembly.id,
        { section: '1', unit: '302' },
        await pdf('PROXY'),
      ).expect(201);
      expect(beforeClose.documentCount).toBe(4);

      const { body } = await close(assembly.id).expect(200);
      const closed = body as AssemblyBody;

      expect(closed.status).toBe('CLOSED');
      expect(closed.documents.map(({ type }) => type).sort()).toEqual(
        [
          'ANNEX',
          'ATTENDANCE',
          'CONVOCATION',
          'MINUTES',
          'PROXIES_MERGED',
        ].sort(),
      );
      expect(closed.documents.some(({ id }) => id === pending.id)).toBe(false);
      expect(closed.proxies).toHaveLength(3);
      expect(closed.proxies.some(({ id }) => id === pendingProxy.id)).toBe(
        false,
      );
      expect(closed.proxies.every(({ url }) => url !== null)).toBe(true);

      const [merged] = await dataSource.query<{ storage_key: string }[]>(
        `SELECT storage_key FROM assembly_documents WHERE assembly_id = $1 AND type = 'PROXIES_MERGED'`,
        [assembly.id],
      );
      const mergedPdf = await PDFDocument.load(
        storage.objects.get(merged.storage_key)!.body,
      );
      expect(mergedPdf.getPageCount()).toBe(6);

      await requestProxy(
        assembly.id,
        { section: '1', unit: '302' },
        await pdf('PROXY'),
      ).expect(409);
      await requestUpload(assembly.id, await pdf('ANNEX', 1, 'Otro')).expect(
        409,
      );
      await http()
        .patch(`${API}/tenant/assemblies/${assembly.id}`)
        .set(bearer(tokens.pinos))
        .send({ type: 'ORDINARY', heldOn: '2026-03-15' })
        .expect(409);
      await close(assembly.id).expect(409);

      const actions = await dataSource.getRepository(AuditLog).find({
        where: { entityId: assembly.id },
      });
      expect(actions.map(({ action }) => action)).toEqual(
        expect.arrayContaining([
          'ASSEMBLY_CREATED',
          'ASSEMBLY_DOCUMENT_ADDED',
          'ASSEMBLY_PROXY_ADDED',
          'ASSEMBLY_CLOSED',
        ]),
      );
    });

    it('los triggers de BD protegen el expediente cerrado', async () => {
      const assembly = await createAssembly();
      await uploadRequired(assembly.id);
      await close(assembly.id).expect(200);

      await expect(
        dataSource.query(
          `UPDATE assemblies SET held_on = '2020-01-01' WHERE id = $1`,
          [assembly.id],
        ),
      ).rejects.toThrow('cerrado');
      await expect(
        dataSource.query(
          `DELETE FROM assembly_documents WHERE assembly_id = $1`,
          [assembly.id],
        ),
      ).rejects.toThrow('cerrado');
    });

    it('el trigger impide borrar un documento confirmado de un expediente abierto', async () => {
      const assembly = await createAssembly();
      await upload(assembly.id, await pdf('CONVOCATION'));

      await expect(
        dataSource.query(
          `DELETE FROM assembly_documents WHERE assembly_id = $1`,
          [assembly.id],
        ),
      ).rejects.toThrow('no se puede eliminar');
    });
  });

  describe('aislamiento y autorización', () => {
    it('otro conjunto no ve la asamblea', async () => {
      const assembly = await createAssembly();
      await http()
        .get(`${API}/tenant/assemblies/${assembly.id}`)
        .set(bearer(tokens.robles))
        .expect(404);
      await http()
        .post(`${API}/tenant/assemblies/${assembly.id}/close`)
        .set(bearer(tokens.robles))
        .expect(404);
    });

    it('un residente recibe 403', async () => {
      await http()
        .get(`${API}/tenant/assemblies`)
        .set(bearer(tokens.resident))
        .expect(403);
    });
  });
});
