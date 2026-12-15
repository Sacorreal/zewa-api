import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import {
  bootstrapSuperAdmin,
  resetSuperAdminPassword,
  SuperAdminBootstrapError,
} from '../src/cli/superadmin-bootstrap';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import { hashToken } from '../src/utils/crypto/secure-token';
import { PNG_BYTES } from '../src/utils/image/image.fixtures';
import type {
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import { createTestApp } from './utils/test-app';
import type { StructureBody } from './utils/structure';

const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'clave-administrador-1';
const API = '/api/v1';

interface Client {
  id: string;
  status: string;
  taxId: string;
  logoUrl: string | null;
}

interface Attachment {
  bytes: Buffer;
  name: string;
  type: string;
}

/** Documento de contexto: `title` es el nombre que le da el SUPERADMIN. */
interface ContextDocument extends Attachment {
  title: string;
}

const REGULATION: ContextDocument = {
  title: 'Reglamento de propiedad horizontal',
  bytes: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'),
  name: 'Reglamento PH.pdf',
  type: 'application/pdf',
};
const HANDBOOK: ContextDocument = {
  title: 'Manual de convivencia',
  bytes: Buffer.from('%PDF-1.7 manual de convivencia'),
  name: 'manual.pdf',
  type: 'application/pdf',
};

describe('Administración global de clientes (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let rootToken: string;

  const http = () => request(app.getHttpServer());

  const login = (user: string, password: string) =>
    http().post(`${API}/auth/login`).send({ email: user, password });

  const createClient = (
    fields: {
      name: string;
      taxId: string;
      administratorEmail: string;
      unitSectionLabel?: string;
      unitLabel?: string;
      parkingsPerUnit?: string;
    },
    files: {
      logo?: Attachment;
      documents?: ContextDocument[];
      structure?: string;
    } = {},
    token = rootToken,
  ) => {
    const call = http()
      .post(`${API}/admin/clients`)
      .set('Authorization', `Bearer ${token}`)
      .field('name', fields.name)
      .field('taxId', fields.taxId)
      .field('administratorEmail', fields.administratorEmail);
    if (fields.unitSectionLabel !== undefined) {
      void call.field('unitSectionLabel', fields.unitSectionLabel);
    }
    if (fields.unitLabel !== undefined) {
      void call.field('unitLabel', fields.unitLabel);
    }
    if (fields.parkingsPerUnit !== undefined) {
      void call.field('parkingsPerUnit', fields.parkingsPerUnit);
    }
    const attach = (field: string, file: Attachment) =>
      call.attach(field, file.bytes, {
        filename: file.name,
        contentType: file.type,
      });
    if (files.logo) void attach('logo', files.logo);
    if (files.structure) {
      void attach('structure', {
        bytes: Buffer.from(files.structure, 'utf8'),
        name: 'estructura.csv',
        type: 'text/csv',
      });
    }
    for (const document of files.documents ?? []) {
      void call.field('documentNames', document.title);
      void attach('documents', document);
    }
    return call;
  };

  const addDocument = (clientId: string, document: ContextDocument) =>
    http()
      .post(`${API}/admin/clients/${clientId}/documents`)
      .set('Authorization', `Bearer ${rootToken}`)
      .field('name', document.title)
      .attach('file', document.bytes, {
        filename: document.name,
        contentType: document.type,
      });

  const clientDetail = (id: string) =>
    http()
      .get(`${API}/admin/clients/${id}`)
      .set('Authorization', `Bearer ${rootToken}`);

  const acceptInvitation = (token: string, password?: string) =>
    http()
      .post(`${API}/auth/invitations/accept`)
      .send(password ? { token, password } : { token });

  /** Login del administrador + selección del tenant (alcance `tenant`). */
  const tenantTokenFor = async (adminEmail: string, tenantId: string) => {
    const { body } = await login(adminEmail, ADMIN_PASSWORD);
    const selection = await http()
      .post(`${API}/auth/tenant-session`)
      .set('Authorization', `Bearer ${body.tokens.accessToken as string}`)
      .send({ tenantId });
    return selection;
  };

  const currentTenant = (token: string) =>
    http().get(`${API}/tenant/current`).set('Authorization', `Bearer ${token}`);

  const setStatus = (id: string, status: string) =>
    http()
      .patch(`${API}/admin/clients/${id}/status`)
      .set('Authorization', `Bearer ${rootToken}`)
      .send({ status });

  beforeAll(async () => {
    ({ app, dataSource, email, storage } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  describe('CA-01 bootstrap del SUPERADMIN', () => {
    it('crea el superadministrador cuando no existe ninguno', async () => {
      const superAdmin = await bootstrapSuperAdmin(
        ROOT,
        dataSource,
        new PasswordHasher(),
      );
      expect(superAdmin.platformRole).toBe('SUPERADMIN');
    });

    it('no permite un segundo bootstrap', async () => {
      await expect(
        bootstrapSuperAdmin(
          { email: 'otro@zewa.test', password: 'otra-clave-segura' },
          dataSource,
          new PasswordHasher(),
        ),
      ).rejects.toThrow(SuperAdminBootstrapError);
    });
  });

  describe('CA-02 autenticación global', () => {
    it('el SUPERADMIN obtiene una sesión de alcance global', async () => {
      const response = await login(ROOT.email, ROOT.password).expect(200);
      expect(response.body.tokens.scope).toBe('global');
      rootToken = response.body.tokens.accessToken as string;
    });

    it('sin token, los endpoints globales responden 401', async () => {
      await http().get(`${API}/admin/clients`).expect(401);
    });

    it('el dashboard muestra los indicadores', async () => {
      const { body } = await http()
        .get(`${API}/admin/clients/stats`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(body).toEqual({
        total: 0,
        active: 0,
        pendingActivation: 0,
        suspended: 0,
      });
    });

    it('la contraseña incorrecta se rechaza con un mensaje genérico', async () => {
      const { body } = await login(ROOT.email, 'clave-equivocada').expect(401);
      expect(body.message).toBe('Correo o contraseña incorrectos.');
    });
  });

  describe('CA-03 a CA-08: registro, invitación y activación', () => {
    let pinos: Client;

    it('CA-03/04/06 crea el cliente sin logo, pendiente, y envía la invitación', async () => {
      const { body } = await createClient({
        name: '  Conjunto Los Pinos ',
        taxId: '900.123.456-8',
        administratorEmail: 'Admin@LosPinos.test',
      }).expect(201);

      pinos = body.client as Client;
      expect(body.client).toMatchObject({
        name: 'Conjunto Los Pinos',
        taxId: '900123456-8',
        administratorEmail: 'admin@lospinos.test',
        status: 'PENDING_ACTIVATION',
        logoUrl: null,
      });
      expect(body.invitation).toMatchObject({
        email: 'admin@lospinos.test',
        deliveryStatus: 'SENT',
      });

      const [{ token_hash: storedHash }] = await dataSource.query<
        Array<{ token_hash: string }>
      >('SELECT token_hash FROM invitations');
      const token = email.lastTokenFor('admin@lospinos.test');
      expect(storedHash).toHaveLength(64);
      expect(storedHash).not.toBe(token);
    });

    it('CA-05 rechaza un NIT duplicado aunque cambie su presentación', async () => {
      const { body } = await createClient({
        name: 'Otro conjunto',
        taxId: '900 123 456',
        administratorEmail: 'otro@conjunto.test',
      }).expect(409);
      expect(body.message).toBe(
        'Ya existe un cliente registrado con el NIT 900123456-8.',
      );
    });

    it('rechaza NIT con dígito de verificación inválido y correo mal formado', async () => {
      const { body } = await createClient({
        name: 'Conjunto X',
        taxId: '900123456-1',
        administratorEmail: 'no-es-correo',
      }).expect(400);
      expect(body.message).toEqual(
        expect.arrayContaining([
          'El dígito de verificación del NIT no es válido.',
          'Ingresa un correo electrónico válido.',
        ]),
      );
    });

    it('el administrador no puede iniciar sesión antes de activar', async () => {
      await login('admin@lospinos.test', ADMIN_PASSWORD).expect(401);
    });

    it('valida la invitación y pide definir contraseña', async () => {
      const token = email.lastTokenFor('admin@lospinos.test');
      const { body } = await http()
        .post(`${API}/auth/invitations/validate`)
        .send({ token })
        .expect(200);
      expect(body).toMatchObject({
        clientName: 'Conjunto Los Pinos',
        email: 'admin@lospinos.test',
        requiresPassword: true,
      });
    });

    it('exige una contraseña robusta al aceptar', async () => {
      const token = email.lastTokenFor('admin@lospinos.test');
      await acceptInvitation(token, 'corta').expect(400);
    });

    it('CA-07 acepta la invitación, activa la cuenta y el cliente', async () => {
      const token = email.lastTokenFor('admin@lospinos.test');
      await acceptInvitation(token, ADMIN_PASSWORD).expect(200);

      const { body } = await http()
        .get(`${API}/admin/clients/${pinos.id}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(body.status).toBe('ACTIVE');
      expect(body.activatedAt).not.toBeNull();
      expect(body.memberships).toEqual([
        expect.objectContaining({
          email: 'admin@lospinos.test',
          status: 'ACTIVE',
          roles: ['ADMINISTRADOR'],
        }),
      ]);
      expect(body.invitation.state).toBe('ACCEPTED');
    });

    it('CA-08 una invitación utilizada no puede volver a aceptarse', async () => {
      const token = email.lastTokenFor('admin@lospinos.test');
      const { body } = await acceptInvitation(token, ADMIN_PASSWORD).expect(
        400,
      );
      expect(body.message).toContain('ya fue utilizada');
    });

    it('CA-08 una invitación expirada se rechaza', async () => {
      await createClient({
        name: 'Conjunto Expirado',
        taxId: '800197268-4',
        administratorEmail: 'expira@conjunto.test',
      }).expect(201);
      await dataSource.query(
        `UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE accepted_at IS NULL`,
      );

      const token = email.lastTokenFor('expira@conjunto.test');
      const { body } = await acceptInvitation(token, ADMIN_PASSWORD).expect(
        400,
      );
      expect(body.message).toContain('expiró');
    });

    it('un token inexistente se rechaza sin dar detalles', async () => {
      const { body } = await acceptInvitation(
        'token-falso',
        ADMIN_PASSWORD,
      ).expect(400);
      expect(body.message).toBe('El enlace de activación no es válido.');
    });
  });

  describe('estructura del conjunto', () => {
    it('el CSV de torres y apartamentos crea los inmuebles del conjunto', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Con Estructura',
          taxId: '901234567-7',
          administratorEmail: 'estructura@conjunto.test',
        },
        { structure: 'torre;apartamento\n1;101\n1;102\nb;201\n' },
      ).expect(201);

      const { body: structure } = await http()
        .get(`${API}/admin/clients/${body.client.id as string}/structure`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(
        (structure as StructureBody).sections.map(
          ({ section, units }) =>
            `${section}:${units.map(({ unit }) => unit).join(',')}`,
        ),
      ).toEqual(['1:101,102', 'B:201']);
    });

    it('registra el coeficiente de la unidad y sus parqueaderos según el máximo del conjunto', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Parqueaderos',
          taxId: '901234574-9',
          administratorEmail: 'parqueaderos@conjunto.test',
          parkingsPerUnit: '2',
        },
        {
          structure:
            'torre;apartamento;coeficiente_apartamento;expensa_comun;numero_parqueadero_1;coeficiente_parqueadero_1;numero_parqueadero_2;coeficiente_parqueadero_2\n' +
            '1;101;0,4523;$ 350.000;p-12;0,05;P-13;\n1;102;0,5;;;;;\n',
        },
      ).expect(201);
      expect(body.client.parkingsPerUnit).toBe(2);
      const tenantId = body.client.id as string;

      const parkingsOf = () =>
        dataSource.query<
          {
            unit: string;
            position: number;
            number: string;
            coefficient: string | null;
          }[]
        >(
          `SELECT p.unit, pp.position, pp.number, pp.coefficient FROM property_parkings pp JOIN properties p ON p.id = pp.property_id WHERE pp.tenant_id = $1 ORDER BY p.unit, pp.position`,
          [tenantId],
        );
      expect(await parkingsOf()).toEqual([
        { unit: '101', position: 1, number: 'P-12', coefficient: '0.050000' },
        { unit: '101', position: 2, number: 'P-13', coefficient: null },
      ]);
      const valuesOf = () =>
        dataSource.query<
          {
            unit: string;
            coefficient: string | null;
            monthly_fee: string | null;
          }[]
        >(
          `SELECT unit, coefficient, monthly_fee FROM properties WHERE tenant_id = $1 ORDER BY unit`,
          [tenantId],
        );
      expect(await valuesOf()).toEqual([
        { unit: '101', coefficient: '0.452300', monthly_fee: '350000' },
        { unit: '102', coefficient: '0.500000', monthly_fee: null },
      ]);

      const template = await http()
        .get(`${API}/admin/clients/${tenantId}/structure-template`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(template.text).toContain(
        'numero_parqueadero_2;coeficiente_parqueadero_2',
      );

      // Sin parqueaderos en la fila se conservan; con ellos, reemplazan los de la unidad.
      const { body: imported } = await http()
        .post(`${API}/admin/clients/${tenantId}/structure/import`)
        .set('Authorization', `Bearer ${rootToken}`)
        .attach(
          'file',
          Buffer.from(
            'torre;apartamento;expensa_comun;numero_parqueadero_1;coeficiente_parqueadero_1\n1;101;;;\n1;102;420.000;P-20;0,06\n1;103;;;\n',
          ),
          { filename: 'estructura.csv', contentType: 'text/csv' },
        )
        .expect(200);
      expect(imported).toEqual({ created: 1, updated: 1 });
      expect(await valuesOf()).toEqual([
        { unit: '101', coefficient: '0.452300', monthly_fee: '350000' },
        { unit: '102', coefficient: '0.500000', monthly_fee: '420000' },
        { unit: '103', coefficient: null, monthly_fee: null },
      ]);
      expect(await parkingsOf()).toEqual([
        { unit: '101', position: 1, number: 'P-12', coefficient: '0.050000' },
        { unit: '101', position: 2, number: 'P-13', coefficient: null },
        { unit: '102', position: 1, number: 'P-20', coefficient: '0.060000' },
      ]);

      const { body: refused } = await http()
        .patch(`${API}/admin/clients/${tenantId}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .send({ parkingsPerUnit: 1 })
        .expect(409);
      expect(refused.message).toContain('2 parqueaderos');
    });

    it('rechaza el coeficiente del parqueadero sin su número', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Parqueadero Inválido',
          taxId: '901234575-6',
          administratorEmail: 'parqueadero-invalido@conjunto.test',
        },
        {
          structure:
            'torre;apartamento;numero_parqueadero;coeficiente_parqueadero\n1;101;;0,05\n',
        },
      ).expect(400);
      expect(body.message[1]).toContain(
        'El coeficiente del parqueadero exige su número.',
      );
    });

    it('un CSV con errores no crea el cliente', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Estructura Inválida',
          taxId: '901234568-4',
          administratorEmail: 'invalida@conjunto.test',
        },
        { structure: 'torre;apartamento\n1;101\n1;101\n' },
      ).expect(400);
      expect(body.message[1]).toContain('ya aparece en la fila 2');

      const [{ count }] = await dataSource.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM tenants WHERE tax_id = '901234568-4'`,
      );
      expect(count).toBe(0);
    });
  });

  describe('esquema de ubicación de las unidades', () => {
    const structureOf = async (clientId: string) =>
      (
        await http()
          .get(`${API}/admin/clients/${clientId}/structure`)
          .set('Authorization', `Bearer ${rootToken}`)
          .expect(200)
      ).body as StructureBody;

    const updateClient = (clientId: string, fields: Record<string, string>) =>
      http()
        .patch(`${API}/admin/clients/${clientId}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .send(fields);

    it('usa los nombres del conjunto en el CSV (manzana y casa)', async () => {
      const template = await http()
        .get(`${API}/admin/clients/structure-template`)
        .query({ unitSectionLabel: 'Manzana', unitLabel: 'Casa' })
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(template.text).toContain('manzana;casa');

      const { body } = await createClient(
        {
          name: 'Conjunto Manzanas',
          taxId: '901234571-7',
          administratorEmail: 'manzanas@conjunto.test',
          unitSectionLabel: 'Manzana',
          unitLabel: 'Casa',
        },
        { structure: 'manzana;casa\n3;12\n3;2\n' },
      ).expect(201);
      expect(body.client.locationScheme).toEqual({
        sectionLabel: 'Manzana',
        unitLabel: 'Casa',
      });

      const structure = await structureOf(body.client.id as string);
      expect(structure.scheme).toEqual({
        sectionLabel: 'Manzana',
        unitLabel: 'Casa',
      });
      expect(
        structure.sections.map(
          ({ section, units }) =>
            `${section}:${units.map(({ unit }) => unit).join(',')}`,
        ),
      ).toEqual(['3:2,12']);
    });

    it('admite conjuntos sin agrupación: la unidad es única en el conjunto', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Casas',
          taxId: '901234572-4',
          administratorEmail: 'casas@conjunto.test',
          unitSectionLabel: '',
          unitLabel: 'Casa',
        },
        { structure: 'casa\n1\n2\n' },
      ).expect(201);
      const clientId = body.client.id as string;

      const structure = await structureOf(clientId);
      expect(structure.scheme).toEqual({
        sectionLabel: null,
        unitLabel: 'Casa',
      });
      expect(structure.sections).toEqual([
        {
          section: null,
          units: [
            { id: expect.any(String) as string, unit: '1' },
            { id: expect.any(String) as string, unit: '2' },
          ],
        },
      ]);

      const { body: repeated } = await http()
        .post(`${API}/admin/clients/${clientId}/structure/import`)
        .set('Authorization', `Bearer ${rootToken}`)
        .attach('file', Buffer.from('casa\n2\n3\n'), {
          filename: 'estructura.csv',
          contentType: 'text/csv',
        })
        .expect(200);
      expect(repeated).toEqual({ created: 1, updated: 0 });

      const template = await http()
        .get(`${API}/admin/clients/${clientId}/structure-template`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(template.text.trim()).toBe(
        'casa;coeficiente_casa;expensa_comun;numero_parqueadero;coeficiente_parqueadero',
      );
    });

    it('con unidades registradas cambia los nombres, pero no la cantidad de niveles', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Bloques',
          taxId: '901234573-1',
          administratorEmail: 'bloques@conjunto.test',
        },
        { structure: 'torre;apartamento\n1;101\n' },
      ).expect(201);
      const clientId = body.client.id as string;
      expect(body.client.locationScheme).toEqual({
        sectionLabel: 'Torre',
        unitLabel: 'Apartamento',
      });

      const { body: renamed } = await updateClient(clientId, {
        unitSectionLabel: 'Bloque',
      }).expect(200);
      expect(renamed.locationScheme).toEqual({
        sectionLabel: 'Bloque',
        unitLabel: 'Apartamento',
      });

      await updateClient(clientId, { unitSectionLabel: '' }).expect(409);
      await updateClient(clientId, {
        unitSectionLabel: 'Apartamento',
      }).expect(400);
      await updateClient(clientId, { unitLabel: 'Ca$a' }).expect(400);
    });
  });

  describe('logo', () => {
    it('acepta un PNG válido y guarda la referencia, no el binario', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Con Logo',
          taxId: '860002964-4',
          administratorEmail: 'logo@conjunto.test',
        },
        { logo: { bytes: PNG_BYTES, name: 'logo.png', type: 'image/png' } },
      ).expect(201);

      expect(body.client.logoUrl).toMatch(
        /^https:\/\/cdn\.test\/tenants\/[\w-]+\/branding\/.+\.png$/,
      );
      const [{ logo_key: logoKey }] = await dataSource.query<
        Array<{ logo_key: string }>
      >('SELECT logo_key FROM tenants WHERE id = $1', [body.client.id]);
      expect(logoKey).toMatch(/^tenants\/.+\/branding\//);
    });

    it('rechaza un archivo que no es imagen aunque declare image/png', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Logo Falso',
          taxId: '899999034-1',
          administratorEmail: 'falso@conjunto.test',
        },
        {
          logo: {
            bytes: Buffer.from('%PDF-1.7'),
            name: 'logo.png',
            type: 'image/png',
          },
        },
      ).expect(400);
      expect(body.message).toBe('El logo debe ser una imagen PNG.');

      const [{ count }] = await dataSource.query<Array<{ count: string }>>(
        `SELECT count(*) FROM tenants WHERE tax_id = '899999034-1'`,
      );
      expect(count).toBe('0');
    });
  });

  describe('documentos de contexto del agente de IA', () => {
    const documentRows = (tenantId: string) =>
      dataSource.query<
        Array<{ storage_key: string; name: string; file_name: string }>
      >(
        'SELECT storage_key, name, file_name FROM tenant_documents WHERE tenant_id = $1 ORDER BY created_at',
        [tenantId],
      );

    it('se cargan varios, en cualquier formato y con su nombre, al crear el cliente', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Con Documentos',
          taxId: '900500001-8',
          administratorEmail: 'documentos@conjunto.test',
        },
        { documents: [REGULATION, HANDBOOK] },
      ).expect(201);
      const id = body.client.id as string;

      // Se registran en la misma transacción (mismo `created_at`): el orden no es parte del contrato.
      const rows = await documentRows(id);
      expect(rows.map(({ name, file_name }) => [name, file_name])).toEqual(
        expect.arrayContaining([
          [REGULATION.title, REGULATION.name],
          [HANDBOOK.title, HANDBOOK.name],
        ]),
      );
      expect(rows).toHaveLength(2);
      for (const { storage_key: key } of rows) {
        expect(key.startsWith(`tenants/${id}/documents/`)).toBe(true);
        expect(storage.objects.get(key)?.visibility).toBe('private');
      }

      const detail = await clientDetail(id).expect(200);
      const documents = detail.body.documents as Array<{ url: string }>;
      expect(documents).toHaveLength(2);
      expect(documents).toContainEqual(
        expect.objectContaining({
          name: HANDBOOK.title,
          fileName: HANDBOOK.name,
          contentType: HANDBOOK.type,
          sizeBytes: HANDBOOK.bytes.length,
        }),
      );
      for (const { url } of documents) {
        expect(url).toMatch(/^https:\/\/signed\.test\//);
      }
    });

    it('son opcionales: sin archivos el detalle no tiene documentos', async () => {
      const { body } = await createClient({
        name: 'Conjunto Sin Documentos',
        taxId: '900500002-5',
        administratorEmail: 'sindocumentos@conjunto.test',
      }).expect(201);

      const detail = await clientDetail(body.client.id as string).expect(200);
      expect(detail.body.documents).toEqual([]);
    });

    it('rechaza un archivo sin nombre y no crea el cliente', async () => {
      const { body } = await http()
        .post(`${API}/admin/clients`)
        .set('Authorization', `Bearer ${rootToken}`)
        .field('name', 'Conjunto Documento Sin Nombre')
        .field('taxId', '900500003-2')
        .field('administratorEmail', 'sinnombre@conjunto.test')
        .attach('documents', HANDBOOK.bytes, {
          filename: HANDBOOK.name,
          contentType: HANDBOOK.type,
        })
        .expect(400);
      expect(body.message).toBe(
        'Cada documento debe tener un nombre y un archivo.',
      );

      const [{ count }] = await dataSource.query<Array<{ count: string }>>(
        `SELECT count(*) FROM tenants WHERE tax_id = '900500003-2'`,
      );
      expect(count).toBe('0');
    });

    it('se agregan y eliminan después, con auditoría, y el archivo se borra', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Gestión Documentos',
          taxId: '900500004-1',
          administratorEmail: 'gestiondocs@conjunto.test',
        },
        { documents: [REGULATION] },
      ).expect(201);
      const id = body.client.id as string;

      const added = await addDocument(id, HANDBOOK).expect(201);
      expect(added.body).toMatchObject({
        name: HANDBOOK.title,
        fileName: HANDBOOK.name,
      });
      expect(await documentRows(id)).toHaveLength(2);

      const [{ storage_key: regulationKey }] = await documentRows(id);
      const regulationId = (
        (await clientDetail(id).expect(200)).body.documents as Array<{
          id: string;
          name: string;
        }>
      ).find(({ name }) => name === REGULATION.title)?.id;

      await http()
        .delete(`${API}/admin/clients/${id}/documents/${regulationId}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(204);

      expect(storage.objects.has(regulationKey)).toBe(false);
      const detail = await clientDetail(id).expect(200);
      expect(
        (detail.body.documents as Array<{ name: string }>).map(
          ({ name }) => name,
        ),
      ).toEqual([HANDBOOK.title]);
      const actions = (detail.body.history as Array<{ action: string }>).map(
        ({ action }) => action,
      );
      expect(actions).toEqual(
        expect.arrayContaining([
          'TENANT_DOCUMENT_ADDED',
          'TENANT_DOCUMENT_REMOVED',
        ]),
      );
    });

    it('el SUPERADMIN los lista y edita (renombrar y reemplazar el archivo)', async () => {
      const { body } = await createClient(
        {
          name: 'Conjunto Edición Documentos',
          taxId: '900500009-6',
          administratorEmail: 'ediciondocs@conjunto.test',
        },
        { documents: [REGULATION] },
      ).expect(201);
      const id = body.client.id as string;
      const documentsPath = `${API}/admin/clients/${id}/documents`;

      const listed = await http()
        .get(documentsPath)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      const [document] = listed.body as Array<{ id: string; name: string }>;
      expect(document.name).toBe(REGULATION.title);
      const [{ storage_key: previousKey }] = await documentRows(id);

      const edited = await http()
        .patch(`${documentsPath}/${document.id}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .field('name', 'Reglamento PH actualizado')
        .attach('file', HANDBOOK.bytes, {
          filename: HANDBOOK.name,
          contentType: HANDBOOK.type,
        })
        .expect(200);
      expect(edited.body).toMatchObject({
        id: document.id,
        name: 'Reglamento PH actualizado',
        fileName: HANDBOOK.name,
        contentType: HANDBOOK.type,
        sizeBytes: HANDBOOK.bytes.length,
      });

      const [row] = await documentRows(id);
      expect(row.storage_key).not.toBe(previousKey);
      expect(row.storage_key.startsWith(`tenants/${id}/documents/`)).toBe(true);
      expect(storage.objects.has(previousKey)).toBe(false);
      expect(storage.objects.has(row.storage_key)).toBe(true);

      const [audit] = await dataSource.query<
        Array<{ previous_values: object; new_values: object }>
      >(
        `SELECT previous_values, new_values FROM audit_logs WHERE action = 'TENANT_DOCUMENT_UPDATED' AND entity_id = $1`,
        [document.id],
      );
      expect(audit.previous_values).toMatchObject({ name: REGULATION.title });
      expect(audit.new_values).toMatchObject({
        name: 'Reglamento PH actualizado',
        fileName: HANDBOOK.name,
      });
      expect(JSON.stringify(audit)).not.toContain('tenants/');
    });

    it('no elimina documentos de otro cliente', async () => {
      const owner = await createClient(
        {
          name: 'Conjunto Dueño Documento',
          taxId: '900500005-7',
          administratorEmail: 'duenodoc@conjunto.test',
        },
        { documents: [REGULATION] },
      ).expect(201);
      const other = await createClient({
        name: 'Conjunto Ajeno Documento',
        taxId: '900500006-4',
        administratorEmail: 'ajenodoc@conjunto.test',
      }).expect(201);
      const [{ id: documentId }] = (
        await clientDetail(owner.body.client.id as string).expect(200)
      ).body.documents as Array<{ id: string }>;

      await http()
        .delete(
          `${API}/admin/clients/${other.body.client.id as string}/documents/${documentId}`,
        )
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(404);
      expect(await documentRows(owner.body.client.id as string)).toHaveLength(
        1,
      );
    });

    it('agregar un documento exige nombre y archivo', async () => {
      const { body } = await createClient({
        name: 'Conjunto Documento Incompleto',
        taxId: '900500007-1',
        administratorEmail: 'incompleto@conjunto.test',
      }).expect(201);
      const id = body.client.id as string;

      const withoutFile = await http()
        .post(`${API}/admin/clients/${id}/documents`)
        .set('Authorization', `Bearer ${rootToken}`)
        .field('name', 'Reglamento')
        .expect(400);
      expect(withoutFile.body.message).toBe('Adjunta el documento.');

      const withoutName = await addDocument(id, {
        ...HANDBOOK,
        title: '  ',
      }).expect(400);
      expect(withoutName.body.message).toEqual([
        'Indica el nombre del documento.',
      ]);
    });
  });

  describe('consistencia transaccional', () => {
    it('si la transacción falla no queda ningún registro parcial', async () => {
      const before = await dataSource.query<Array<{ count: string }>>(
        'SELECT count(*) FROM tenants',
      );
      await createClient({
        name: 'Conjunto Inválido',
        taxId: '890903938-8',
        administratorEmail: ROOT.email,
      }).expect(409);
      const after = await dataSource.query<Array<{ count: string }>>(
        'SELECT count(*) FROM tenants',
      );
      expect(after).toEqual(before);
    });

    it('dos registros simultáneos con el mismo NIT: solo uno prospera', async () => {
      const fields = (n: number) => ({
        name: `Conjunto Concurrente ${n}`,
        taxId: '811009788-8',
        administratorEmail: `concurrente${n}@conjunto.test`,
      });
      const statuses = (
        await Promise.all([createClient(fields(1)), createClient(fields(2))])
      ).map(({ status }) => status);

      expect(statuses.sort()).toEqual([201, 409]);
    });

    it('si el correo falla, el cliente queda pendiente y se puede reenviar', async () => {
      email.failNext();
      const { body } = await createClient({
        name: 'Conjunto Sin Correo',
        taxId: '830054539-0',
        administratorEmail: 'sincorreo@conjunto.test',
      }).expect(201);
      expect(body.invitation.deliveryStatus).toBe('FAILED');
      expect(body.client.status).toBe('PENDING_ACTIVATION');

      const resent = await http()
        .post(
          `${API}/admin/clients/${body.client.id as string}/resend-invitation`,
        )
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      expect(resent.body.deliveryStatus).toBe('SENT');

      const token = email.lastTokenFor('sincorreo@conjunto.test');
      await acceptInvitation(token, ADMIN_PASSWORD).expect(200);
    });
  });

  describe('CA-09 a CA-13: aislamiento, estados y multi-cliente', () => {
    let tenantA: string;
    let tenantB: string;
    let tenantC: string;

    beforeAll(async () => {
      const register = async (
        name: string,
        taxId: string,
        adminEmail: string,
      ) => {
        const { body } = await createClient({
          name,
          taxId,
          administratorEmail: adminEmail,
        }).expect(201);
        return body.client.id as string;
      };

      tenantA = await register('Conjunto A', '900500600-1', 'admin-a@test.co');
      tenantB = await register('Conjunto B', '900500601-7', 'admin-b@test.co');
      await acceptInvitation(
        email.lastTokenFor('admin-a@test.co'),
        ADMIN_PASSWORD,
      ).expect(200);
      await acceptInvitation(
        email.lastTokenFor('admin-b@test.co'),
        ADMIN_PASSWORD,
      ).expect(200);

      // El administrador de A también administra C (otra membresía).
      tenantC = await register('Conjunto C', '900500602-4', 'admin-a@test.co');
    });

    it('el ADMINISTRADOR obtiene alcance de cuenta y no accede al panel global', async () => {
      const { body } = await login('admin-a@test.co', ADMIN_PASSWORD).expect(
        200,
      );
      expect(body.tokens.scope).toBe('account');
      await http()
        .get(`${API}/admin/clients`)
        .set('Authorization', `Bearer ${body.tokens.accessToken as string}`)
        .expect(403);
    });

    it('un token de tenant tampoco sirve para el panel global', async () => {
      const { body } = await tenantTokenFor('admin-a@test.co', tenantA);
      await http()
        .get(`${API}/admin/clients`)
        .set('Authorization', `Bearer ${body.accessToken as string}`)
        .expect(403);
    });

    it('el SUPERADMIN no opera dentro de un tenant con su token global', async () => {
      await currentTenant(rootToken).expect(403);
    });

    it('CA-09 el administrador de A no puede entrar al conjunto B', async () => {
      const selection = await tenantTokenFor('admin-a@test.co', tenantB);
      expect(selection.status).toBe(403);
    });

    it('CA-09 el contexto del tenant sale del token, no de parámetros del cliente', async () => {
      const { body } = await tenantTokenFor('admin-a@test.co', tenantA);
      const response = await currentTenant(body.accessToken as string)
        .query({ tenantId: tenantB })
        .expect(200);
      expect(response.body.id).toBe(tenantA);
    });

    it('CA-13 una invitación a un segundo conjunto reutiliza la identidad', async () => {
      const token = email.lastTokenFor('admin-a@test.co');
      const { body: preview } = await http()
        .post(`${API}/auth/invitations/validate`)
        .send({ token })
        .expect(200);
      expect(preview.requiresPassword).toBe(false);
      await acceptInvitation(token).expect(200);

      const { body } = await login('admin-a@test.co', ADMIN_PASSWORD);
      const memberships = await http()
        .get(`${API}/auth/memberships`)
        .set('Authorization', `Bearer ${body.tokens.accessToken as string}`)
        .expect(200);
      expect(
        (memberships.body as Array<{ tenantId: string }>)
          .map(({ tenantId }) => tenantId)
          .sort(),
      ).toEqual([tenantA, tenantC].sort());
    });

    it('CA-13 opera solo en el tenant seleccionado', async () => {
      const inC = await tenantTokenFor('admin-a@test.co', tenantC);
      const { body } = await currentTenant(
        inC.body.accessToken as string,
      ).expect(200);
      expect(body).toMatchObject({ id: tenantC, roles: ['ADMINISTRADOR'] });
    });

    it('CA-10 al suspender el cliente, sus usuarios dejan de operar de inmediato', async () => {
      const { body } = await tenantTokenFor('admin-b@test.co', tenantB);
      const token = body.accessToken as string;
      await currentTenant(token).expect(200);

      await setStatus(tenantB, 'SUSPENDED').expect(200);
      await currentTenant(token).expect(403);
      expect((await tenantTokenFor('admin-b@test.co', tenantB)).status).toBe(
        403,
      );
    });

    it('CA-11 al reactivar se recupera el acceso sin perder información', async () => {
      const { body } = await setStatus(tenantB, 'ACTIVE').expect(200);
      expect(body.status).toBe('ACTIVE');

      const selection = await tenantTokenFor('admin-b@test.co', tenantB);
      const current = await currentTenant(
        selection.body.accessToken as string,
      ).expect(200);
      expect(current.body).toMatchObject({
        name: 'Conjunto B',
        taxId: '900500601-7',
      });
    });

    it('CA-12 cada operación queda auditada con actor, acción, entidad y fecha', async () => {
      const { body } = await http()
        .get(`${API}/admin/clients/${tenantB}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .expect(200);
      const actions = (body.history as Array<{ action: string }>).map(
        ({ action }) => action,
      );
      expect(actions).toEqual([
        'CLIENT_REACTIVATED',
        'CLIENT_SUSPENDED',
        'INVITATION_ACCEPTED',
        'CLIENT_CREATED',
      ]);
      expect(body.history[0]).toMatchObject({
        actorEmail: ROOT.email,
        previousValues: { status: 'SUSPENDED' },
        newValues: { status: 'ACTIVE' },
      });
    });

    it('la auditoría no admite modificaciones', async () => {
      await expect(
        dataSource.query(`UPDATE audit_logs SET action = 'X'`),
      ).rejects.toThrow(/inmutable/);
      await expect(dataSource.query('DELETE FROM audit_logs')).rejects.toThrow(
        /inmutable/,
      );
    });
  });

  describe('listado, edición y sesiones', () => {
    it('lista con búsqueda por nombre o NIT, filtro por estado y paginación', async () => {
      const auth = { Authorization: `Bearer ${rootToken}` };
      const byName = await http()
        .get(`${API}/admin/clients`)
        .query({ search: 'pinos' })
        .set(auth)
        .expect(200);
      expect(byName.body.items).toHaveLength(1);

      const byNit = await http()
        .get(`${API}/admin/clients`)
        .query({ search: '900.500.601' })
        .set(auth)
        .expect(200);
      expect(byNit.body.items[0].name).toBe('Conjunto B');

      const page = await http()
        .get(`${API}/admin/clients`)
        .query({
          status: 'ACTIVE',
          page: 1,
          pageSize: 2,
          sort: 'createdAt:asc',
        })
        .set(auth)
        .expect(200);
      expect(page.body.items).toHaveLength(2);
      expect(page.body.total).toBeGreaterThan(2);
      expect(page.body.items[0].name).toBe('Conjunto Los Pinos');
    });

    it('edita nombre y NIT y audita los valores anteriores', async () => {
      const { body: list } = await http()
        .get(`${API}/admin/clients`)
        .query({ search: 'Conjunto C' })
        .set('Authorization', `Bearer ${rootToken}`);
      const id = list.items[0].id as string;

      const { body } = await http()
        .patch(`${API}/admin/clients/${id}`)
        .set('Authorization', `Bearer ${rootToken}`)
        .field('name', 'Conjunto C Renovado')
        .field('taxId', '900500602-4')
        .expect(200);
      expect(body.name).toBe('Conjunto C Renovado');

      const [audit] = await dataSource.query<
        Array<{ previous_values: unknown; new_values: unknown }>
      >(
        `SELECT previous_values, new_values FROM audit_logs WHERE action = 'CLIENT_UPDATED' AND tenant_id = $1`,
        [id],
      );
      expect(audit).toEqual({
        previous_values: { name: 'Conjunto C' },
        new_values: { name: 'Conjunto C Renovado' },
      });
    });

    it('rota el refresh token y detecta su reutilización', async () => {
      const { body } = await login(ROOT.email, ROOT.password).expect(200);
      const original = body.tokens.refreshToken as string;

      const rotated = await http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: original })
        .expect(200);
      expect(rotated.body.refreshToken).not.toBe(original);

      // Reutilizar el token ya rotado revoca toda la familia.
      await http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: original })
        .expect(401);
      await http()
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${rotated.body.accessToken as string}`)
        .expect(401);
    });

    it('la sesión dura 48 h desde el login y rotar no la extiende', async () => {
      const HOURS_48_MS = 48 * 3_600_000;
      const startedAt = Date.now();
      const { body } = await login(ROOT.email, ROOT.password).expect(200);
      const { tokens } = body as {
        tokens: {
          accessToken: string;
          accessTokenExpiresAt: string;
          refreshToken: string;
          refreshTokenExpiresAt: string;
        };
      };
      const jwtExp = (token: string) =>
        (
          JSON.parse(
            Buffer.from(token.split('.')[1], 'base64url').toString(),
          ) as { exp: number }
        ).exp * 1000;

      const deadline = Date.parse(tokens.refreshTokenExpiresAt);
      expect(deadline - startedAt).toBeGreaterThanOrEqual(HOURS_48_MS - 5_000);
      expect(deadline - startedAt).toBeLessThanOrEqual(HOURS_48_MS + 5_000);
      expect(Math.abs(jwtExp(tokens.accessToken) - deadline)).toBeLessThan(
        5_000,
      );

      const { body: rotated } = await http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: tokens.refreshToken })
        .expect(200);
      expect(rotated.refreshTokenExpiresAt).toBe(tokens.refreshTokenExpiresAt);
      expect(jwtExp(rotated.accessToken as string)).toBeLessThanOrEqual(
        deadline,
      );

      // Vencida la sesión, renovar falla y el frontend redirige al login.
      await dataSource.query(
        `UPDATE auth_sessions SET expires_at = $1 WHERE refresh_token_hash = $2`,
        [
          new Date(Date.now() - 3_600_000),
          hashToken(rotated.refreshToken as string),
        ],
      );
      await http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: rotated.refreshToken as string })
        .expect(401);
      await http()
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${rotated.accessToken as string}`)
        .expect(401);
    });

    it('el logout invalida el access token de inmediato', async () => {
      const { body } = await login(ROOT.email, ROOT.password).expect(200);
      const auth = {
        Authorization: `Bearer ${body.tokens.accessToken as string}`,
      };

      await http().get(`${API}/auth/me`).set(auth).expect(200);
      await http().post(`${API}/auth/logout`).set(auth).expect(204);
      await http().get(`${API}/auth/me`).set(auth).expect(401);
    });
  });

  // Va al final: cierra todas las sesiones del SUPERADMIN.
  describe('restablecimiento de la contraseña del SUPERADMIN (CLI)', () => {
    const NEW_PASSWORD = 'nueva-clave-superadmin';

    it('rechaza un correo que no es de un superadministrador', async () => {
      await expect(
        resetSuperAdminPassword(
          { email: 'nadie@zewa.test', password: NEW_PASSWORD },
          dataSource,
          new PasswordHasher(),
        ),
      ).rejects.toThrow(SuperAdminBootstrapError);
    });

    it('cambia la contraseña, desbloquea la cuenta y cierra las sesiones', async () => {
      const { body } = await login(ROOT.email, ROOT.password).expect(200);
      const openSession = {
        Authorization: `Bearer ${body.tokens.accessToken as string}`,
      };
      await login(ROOT.email, 'clave-equivocada').expect(401);

      await resetSuperAdminPassword(
        { email: ROOT.email.toUpperCase(), password: NEW_PASSWORD },
        dataSource,
        new PasswordHasher(),
      );

      await http().get(`${API}/auth/me`).set(openSession).expect(401);
      await login(ROOT.email, ROOT.password).expect(401);
      await login(ROOT.email, NEW_PASSWORD).expect(200);

      const [audit] = await dataSource.query<{ count: string }[]>(
        "SELECT count(*) FROM audit_logs WHERE action = 'SUPERADMIN_PASSWORD_RESET'",
      );
      expect(audit.count).toBe('1');
    });
  });
});
