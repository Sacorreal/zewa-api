import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import {
  MembershipRoleName,
  RoleAssignmentStatus,
} from '../src/modules/users/entities/membership-role.entity';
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

/** Estructura que registra el SUPERADMIN al crear Los Pinos. */
const STRUCTURE_CSV = [
  'torre;apartamento',
  '1;101',
  '1;102',
  'torre 2;201',
].join('\r\n');

const PROPERTIES_CSV = [
  'torre;apartamento;expensa_comun',
  '1;101;$ 350.000',
  '1;102;350000',
  'torre 2;201;420.000',
].join('\r\n');

const CENSUS_CSV = [
  'torre;apartamento;relacion;nombres;apellidos;tipo_documento;numero_documento;telefono;correo;ocupacion',
  '1;101;Propietario;Ana;Pérez;CC;1.023.456;3001234567;ana@censo.test;',
  '1;102;PROPIETARIO;Ana;Pérez;;;;ana@censo.test;',
  '1;102;ARRENDATARIO;Luis;Gómez;CE;E-998;;luis@censo.test;',
].join('\r\n');

interface PropertyBody {
  id: string;
  section: string;
  unit: string;
  coefficient: number | null;
  monthlyFee: number | null;
  occupancy: string | null;
  managedByAgency: boolean;
  agencyName: string | null;
  status: string;
  residents: number;
  occupants: { id: string; relation: string; status: string; email: string }[];
}

describe('Dashboard del administrador del conjunto (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let rootToken: string;
  let pinosId: string;
  const tokens: Record<'pinos' | 'robles' | 'resident', string> = {
    pinos: '',
    robles: '',
    resident: '',
  };

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const csvFile = (content: string, name: string) =>
    [
      Buffer.from(content, 'utf8'),
      { filename: name, contentType: 'text/csv' },
    ] as const;

  const createActiveClient = async (
    client: typeof PINOS,
    structure?: string,
  ) => {
    const creation = http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail);
    if (structure) {
      void creation.attach(
        'structure',
        ...csvFile(structure, 'estructura.csv'),
      );
    }
    const { body } = await creation.expect(201);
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

  const importCsv = (
    path: string,
    token: string,
    content: string,
    name: string,
  ) =>
    http()
      .post(`${API}/tenant/${path}`)
      .set(bearer(token))
      .attach('file', ...csvFile(content, name));

  const listProperties = async (token: string, query = '') =>
    (
      await http()
        .get(`${API}/tenant/properties${query}`)
        .set(bearer(token))
        .expect(200)
    ).body as { items: PropertyBody[]; total: number };

  const propertyByUnit = async (unit: string) => {
    const { items } = await listProperties(tokens.pinos, `?search=${unit}`);
    const [property] = items;
    const { body } = await http()
      .get(`${API}/tenant/properties/${property.id}`)
      .set(bearer(tokens.pinos))
      .expect(200);
    return body as PropertyBody;
  };

  beforeAll(async () => {
    ({ app, dataSource, email } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    const { body } = await http()
      .post(`${API}/auth/login`)
      .send(ROOT)
      .expect(200);
    rootToken = body.tokens.accessToken as string;

    pinosId = await createActiveClient(PINOS, STRUCTURE_CSV);
    await createActiveClient(ROBLES);
    tokens.pinos = await administratorToken(PINOS.taxId);
    tokens.robles = await administratorToken(ROBLES.taxId);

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

  describe('perfil del conjunto', () => {
    it('el administrador edita los datos básicos; el NIT no cambia', async () => {
      const { body } = await http()
        .patch(`${API}/tenant/profile`)
        .set(bearer(tokens.pinos))
        .field('name', 'Conjunto Los Pinos P.H.')
        .field('address', ' Calle 1 # 2-3 ')
        .field('city', 'Bogotá')
        .field('phone', '601 555 1234')
        .field('contactEmail', 'administracion@pinos.test')
        .expect(200);

      expect(body).toMatchObject({
        name: 'Conjunto Los Pinos P.H.',
        taxId: '900123456-8',
        address: 'Calle 1 # 2-3',
        city: 'Bogotá',
        phone: '601 555 1234',
        contactEmail: 'administracion@pinos.test',
        logoUrl: null,
      });
    });

    it('no admite cambiar el NIT desde el perfil', async () => {
      await http()
        .patch(`${API}/tenant/profile`)
        .set(bearer(tokens.pinos))
        .field('name', 'Conjunto Los Pinos')
        .field('taxId', '800197268-4')
        .expect(400);
    });
  });

  describe('autorización', () => {
    it.each([
      ['get', '/tenant/profile'],
      ['get', '/tenant/properties'],
      ['get', '/tenant/properties/summary'],
      ['get', '/tenant/census'],
      ['get', '/tenant/census/import-template'],
      ['get', '/tenant/documents'],
      ['get', '/tenant/platform-documents'],
    ] as const)('un residente recibe 403 en %s %s', async (method, path) => {
      await http()
        [method](`${API}${path}`)
        .set(bearer(tokens.resident))
        .expect(403);
    });

    it('el residente sigue entrando a su conjunto', async () => {
      await http()
        .get(`${API}/tenant/current`)
        .set(bearer(tokens.resident))
        .expect(200);
    });

    it('la sesión global no sirve para los endpoints del conjunto', async () => {
      await http()
        .get(`${API}/tenant/properties`)
        .set(bearer(rootToken))
        .expect(403);
    });
  });

  describe('documentos de contexto del agente de IA', () => {
    const addDocument = (token: string, name: string, fileName: string) =>
      http()
        .post(`${API}/tenant/documents`)
        .set(bearer(token))
        .field('name', name)
        .attach('file', Buffer.from(`%PDF-1.7 contenido de ${fileName}`), {
          filename: fileName,
          contentType: 'application/pdf',
        });

    const listDocuments = async (token: string) =>
      (
        await http()
          .get(`${API}/tenant/documents`)
          .set(bearer(token))
          .expect(200)
      ).body as Array<{ id: string; name: string; fileName: string }>;

    it('el administrador agrega documentos PDF y los lista', async () => {
      const { body } = await addDocument(
        tokens.pinos,
        'Manual de convivencia',
        'manual.pdf',
      ).expect(201);

      expect(body).toMatchObject({
        name: 'Manual de convivencia',
        fileName: 'manual.pdf',
        contentType: 'application/pdf',
      });
      expect(body.url).toMatch(/^https:\/\/signed\.test\/tenants\//);
      expect(await listDocuments(tokens.pinos)).toEqual([
        expect.objectContaining({ id: body.id, name: 'Manual de convivencia' }),
      ]);
    });

    it('cada conjunto ve solo sus documentos y no puede borrar los de otro', async () => {
      const [document] = await listDocuments(tokens.pinos);

      expect(await listDocuments(tokens.robles)).toEqual([]);
      await http()
        .delete(`${API}/tenant/documents/${document.id}`)
        .set(bearer(tokens.robles))
        .expect(404);
      expect(await listDocuments(tokens.pinos)).toHaveLength(1);
    });

    it('un residente no puede agregar ni eliminar documentos', async () => {
      const [document] = await listDocuments(tokens.pinos);

      await addDocument(tokens.resident, 'Intento', 'x.pdf').expect(403);
      await http()
        .delete(`${API}/tenant/documents/${document.id}`)
        .set(bearer(tokens.resident))
        .expect(403);
    });

    it('el administrador renombra y reemplaza el archivo de un documento', async () => {
      const [document] = await listDocuments(tokens.pinos);
      const editDocument = (token: string) =>
        http()
          .patch(`${API}/tenant/documents/${document.id}`)
          .set(bearer(token));

      const renamed = await editDocument(tokens.pinos)
        .field('name', 'Manual de convivencia 2026')
        .expect(200);
      expect(renamed.body).toMatchObject({
        id: document.id,
        name: 'Manual de convivencia 2026',
        fileName: 'manual.pdf',
      });

      const replaced = await editDocument(tokens.pinos)
        .attach('file', Buffer.from('%PDF-1.7 v2'), {
          filename: 'manual-v2.pdf',
          contentType: 'application/pdf',
        })
        .expect(200);
      expect(replaced.body).toMatchObject({
        name: 'Manual de convivencia 2026',
        fileName: 'manual-v2.pdf',
        contentType: 'application/pdf',
      });

      const empty = await editDocument(tokens.pinos).expect(400);
      expect(empty.body.message).toBe(
        'Indica el nuevo nombre o adjunta el archivo que reemplaza al actual.',
      );
      await editDocument(tokens.robles).field('name', 'Ajeno').expect(404);
      await editDocument(tokens.resident).field('name', 'Intento').expect(403);
    });

    it('el administrador elimina un documento y queda auditado', async () => {
      const [document] = await listDocuments(tokens.pinos);

      await http()
        .delete(`${API}/tenant/documents/${document.id}`)
        .set(bearer(tokens.pinos))
        .expect(204);

      expect(await listDocuments(tokens.pinos)).toEqual([]);
      const actions = await dataSource.query<Array<{ action: string }>>(
        `SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`,
        [document.id],
      );
      expect(actions.map(({ action }) => action)).toEqual([
        'TENANT_DOCUMENT_ADDED',
        'TENANT_DOCUMENT_UPDATED',
        'TENANT_DOCUMENT_UPDATED',
        'TENANT_DOCUMENT_REMOVED',
      ]);
    });

    it('exige nombre y archivo', async () => {
      const withoutFile = await http()
        .post(`${API}/tenant/documents`)
        .set(bearer(tokens.pinos))
        .field('name', 'Reglamento')
        .expect(400);
      expect(withoutFile.body.message).toBe('Adjunta el documento.');

      await addDocument(tokens.pinos, ' ', 'reglamento.pdf').expect(400);

      const word = await http()
        .post(`${API}/tenant/documents`)
        .set(bearer(tokens.pinos))
        .field('name', 'Reglamento')
        .attach('file', Buffer.from('PK contenido docx'), {
          filename: 'reglamento.docx',
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        })
        .expect(400);
      expect(word.body.message).toBe(
        'El documento «reglamento.docx» debe ser un PDF o un archivo Markdown (.md).',
      );
    });

    it('acepta documentos Markdown', async () => {
      const { body } = await http()
        .post(`${API}/tenant/documents`)
        .set(bearer(tokens.pinos))
        .field('name', 'Reglamento')
        .attach('file', Buffer.from('# Reglamento\n\nArtículo 1.'), {
          filename: 'reglamento.md',
          contentType: 'text/markdown',
        })
        .expect(201);

      expect(body).toMatchObject({
        name: 'Reglamento',
        fileName: 'reglamento.md',
        contentType: 'text/markdown; charset=utf-8',
      });
    });
  });

  describe('inmuebles', () => {
    it('descarga la plantilla CSV', async () => {
      const response = await http()
        .get(`${API}/tenant/properties/import-template`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-disposition']).toContain(
        'plantilla-inmuebles.csv',
      );
      expect(response.text).toContain('torre;apartamento;expensa_comun');
      expect(response.text).not.toContain('coeficiente');
    });

    it('la estructura crea los inmuebles sin coeficiente ni expensa común y alimenta los selects', async () => {
      const { items, total } = await listProperties(tokens.pinos);
      expect(total).toBe(3);
      expect(
        items.every(
          ({ coefficient, monthlyFee }) =>
            coefficient === null && monthlyFee === null,
        ),
      ).toBe(true);

      const { body } = await http()
        .get(`${API}/tenant/structure`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(body).toEqual({
        scheme: { sectionLabel: 'Torre', unitLabel: 'Apartamento' },
        sections: [
          {
            section: '1',
            units: [
              { id: expect.any(String) as string, unit: '101' },
              { id: expect.any(String) as string, unit: '102' },
            ],
          },
          {
            section: 'TORRE 2',
            units: [{ id: expect.any(String) as string, unit: '201' }],
          },
        ],
      });
    });

    it('la carga masiva completa la expensa común (idempotente)', async () => {
      const first = await importCsv(
        'properties/import',
        tokens.pinos,
        PROPERTIES_CSV,
        'inmuebles.csv',
      ).expect(200);
      expect(first.body).toEqual({ created: 0, updated: 3 });

      const second = await importCsv(
        'properties/import',
        tokens.pinos,
        PROPERTIES_CSV.replace('1;101;$ 350.000', '1;101;380000'),
        'inmuebles.csv',
      ).expect(200);
      expect(second.body).toEqual({ created: 0, updated: 3 });

      const { items, total } = await listProperties(tokens.pinos);
      expect(total).toBe(3);
      expect(items.map(({ section, unit }) => `${section}-${unit}`)).toEqual([
        '1-101',
        '1-102',
        'TORRE 2-201',
      ]);
      expect(items.map(({ monthlyFee }) => monthlyFee)).toEqual([
        380000, 350000, 420000,
      ]);
      expect(items[0]).toMatchObject({ coefficient: null, status: 'PENDING' });

      const { body: summary } = await http()
        .get(`${API}/tenant/properties/summary`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(summary).toEqual({
        total: 3,
        coefficientTotal: 0,
        confirmed: 0,
        pending: 3,
        withoutOwners: 3,
      });
    });

    it('rechaza expensas de unidades que no están en la estructura', async () => {
      const { body } = await importCsv(
        'properties/import',
        tokens.pinos,
        'torre;apartamento;expensa_comun\n1;101;400000\n9;901;400000\n',
        'inmuebles.csv',
      ).expect(400);
      expect(body.message[1]).toBe(
        'Fila 3, «apartamento»: Torre 9 - Apartamento 901 no está en la estructura del conjunto.',
      );
      expect((await propertyByUnit('101')).monthlyFee).toBe(380000);
    });

    it('un CSV con errores no guarda nada y devuelve los errores por fila', async () => {
      const { body } = await importCsv(
        'properties/import',
        tokens.pinos,
        'torre;apartamento;expensa_comun\n3;301;400000\n3;302;-1\n',
        'inmuebles.csv',
      ).expect(400);

      expect(body.message).toEqual([
        'El archivo tiene 1 error; no se guardó ningún registro.',
        'Fila 3, «expensa_comun»: La expensa común debe ser un valor en pesos, sin decimales (p. ej. 350.000).',
      ]);
      expect((await listProperties(tokens.pinos)).total).toBe(3);
    });

    it('rechaza archivos que no son CSV', async () => {
      await http()
        .post(`${API}/tenant/properties/import`)
        .set(bearer(tokens.pinos))
        .attach('file', Buffer.from('torre;apartamento'), {
          filename: 'inmuebles.xlsx',
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
        .expect(400);
    });

    it('el coeficiente es opcional: null lo borra y omitirlo lo conserva', async () => {
      const property = await propertyByUnit('102');
      const cleared = await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ coefficient: null })
        .expect(200);
      expect(cleared.body.coefficient).toBeNull();

      await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ coefficient: '0,75' })
        .expect(200);
      const kept = await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ occupancy: 'OWNER_OCCUPIED' })
        .expect(200);
      expect(kept.body.coefficient).toBe(0.75);
    });

    it('la expensa común se edita a mano: acepta pesos con separador, null la borra y omitirla la conserva', async () => {
      const property = await propertyByUnit('102');
      const patch = (body: object) =>
        http()
          .patch(`${API}/tenant/properties/${property.id}`)
          .set(bearer(tokens.pinos))
          .send(body);

      const edited = await patch({ monthlyFee: '$ 365.000' }).expect(200);
      expect(edited.body.monthlyFee).toBe(365000);

      const kept = await patch({ coefficient: '0,75' }).expect(200);
      expect(kept.body).toMatchObject({
        coefficient: 0.75,
        monthlyFee: 365000,
      });

      const rejected = await patch({ monthlyFee: '365000,50' }).expect(400);
      expect(rejected.body.message).toContain(
        'La expensa común debe ser un valor en pesos, sin decimales (p. ej. 350.000).',
      );

      const cleared = await patch({ monthlyFee: null }).expect(200);
      expect(cleared.body.monthlyFee).toBeNull();

      await patch({ monthlyFee: 350000 }).expect(200);
    });

    it('el administrador no crea, renombra ni retira inmuebles', async () => {
      const property = await propertyByUnit('101');
      await http()
        .post(`${API}/tenant/properties`)
        .set(bearer(tokens.pinos))
        .send({ section: '5', unit: '501', coefficient: '0,3' })
        .expect(404);
      await http()
        .delete(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .expect(404);
      await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ section: '5', unit: '501' })
        .expect(400);
    });

    it('cada conjunto ve solo sus inmuebles', async () => {
      expect((await listProperties(tokens.robles)).total).toBe(0);
      const property = await propertyByUnit('101');
      await http()
        .get(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.robles))
        .expect(404);
    });
  });

  describe('estructura del conjunto (SUPERADMIN)', () => {
    const structurePath = (suffix = '') =>
      `${API}/admin/clients/${pinosId}/structure${suffix}`;

    it('descarga la plantilla y agrega unidades sin duplicar las existentes', async () => {
      const template = await http()
        .get(`${API}/admin/clients/structure-template`)
        .set(bearer(rootToken))
        .expect(200);
      expect(template.text).toContain('torre;apartamento');

      const { body } = await http()
        .post(structurePath('/import'))
        .set(bearer(rootToken))
        .attach(
          'file',
          ...csvFile('torre;apartamento\n1;101\n3;301\n', 'estructura.csv'),
        )
        .expect(200);
      expect(body).toEqual({ created: 1, updated: 0 });

      const { body: structure } = await http()
        .get(structurePath())
        .set(bearer(rootToken))
        .expect(200);
      expect(
        (structure as StructureBody).sections.map(({ section }) => section),
      ).toEqual(['1', '3', 'TORRE 2']);
    });

    it('retira una unidad libre y solo el SUPERADMIN gestiona la estructura', async () => {
      const property = await propertyByUnit('301');
      await http()
        .delete(structurePath(`/${property.id}`))
        .set(bearer(tokens.pinos))
        .expect(403);
      await http()
        .delete(structurePath(`/${property.id}`))
        .set(bearer(rootToken))
        .expect(204);
      expect((await listProperties(tokens.pinos)).total).toBe(3);
    });
  });

  describe('censo', () => {
    it('la carga masiva registra a las personas pendientes con su rol', async () => {
      const { body } = await importCsv(
        'census/import',
        tokens.pinos,
        CENSUS_CSV,
        'censo.csv',
      ).expect(200);
      expect(body).toEqual({ created: 3, updated: 0, vehicles: 0, pets: 0 });

      const leased = await propertyByUnit('102');
      expect(leased).toMatchObject({ occupancy: 'LEASED', status: 'PENDING' });
      expect(leased.occupants).toEqual([
        expect.objectContaining({
          relation: 'OWNER',
          status: 'PENDING',
          email: 'ana@censo.test',
        }),
        expect.objectContaining({
          relation: 'LESSEE',
          status: 'PENDING',
          email: 'luis@censo.test',
        }),
      ]);
      expect((await propertyByUnit('101')).occupancy).toBe('OWNER_OCCUPIED');

      const ana = await dataSource
        .getRepository(User)
        .findOneByOrFail({ email: 'ana@censo.test' });
      expect(ana.status).toBe(UserStatus.PendingActivation);
      expect(ana.passwordHash).toBeNull();
      const membership = await dataSource
        .getRepository(Membership)
        .findOneOrFail({
          where: { userId: ana.id },
          relations: { roles: true },
        });
      expect(membership).toMatchObject({
        status: MembershipStatus.Pending,
        firstName: 'Ana',
        documentType: 'CC',
        documentNumber: '1023456',
      });
      expect(membership.roles?.map(({ role }) => role)).toEqual([
        MembershipRoleName.Propietario,
      ]);

      const again = await importCsv(
        'census/import',
        tokens.pinos,
        CENSUS_CSV,
        'censo.csv',
      ).expect(200);
      expect(again.body).toEqual({
        created: 0,
        updated: 3,
        vehicles: 0,
        pets: 0,
      });
    });

    it('una persona del censo no puede iniciar sesión hasta confirmar', async () => {
      await http()
        .post(`${API}/auth/login/resident`)
        .send({ email: 'ana@censo.test', password: 'cualquier-clave-1' })
        .expect(401);
    });

    it('valida el censo contra los inmuebles del conjunto', async () => {
      const { body } = await importCsv(
        'census/import',
        tokens.pinos,
        'torre;apartamento;relacion;nombres;apellidos;correo\n9;901;propietario;Eva;Ruiz;eva@censo.test\n',
        'censo.csv',
      ).expect(400);
      expect(body.message[1]).toBe(
        'Fila 2, «apartamento»: Torre 9 - Apartamento 901 no está en la estructura del conjunto.',
      );
    });

    it('busca en el censo por nombre o apartamento', async () => {
      const { body } = await http()
        .get(`${API}/tenant/census?search=gómez`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(body.total).toBe(1);
      expect(body.items[0]).toMatchObject({
        firstName: 'Luis',
        property: { section: '1', unit: '102' },
      });
    });

    it('no elimina un inmueble con personas ni registra arrendatarios en uno no arrendado', async () => {
      const ownerOccupied = await propertyByUnit('101');
      await http()
        .delete(`${API}/admin/clients/${pinosId}/structure/${ownerOccupied.id}`)
        .set(bearer(rootToken))
        .expect(409);
      await http()
        .post(`${API}/tenant/properties/${ownerOccupied.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({
          email: 'otro@censo.test',
          relation: 'LESSEE',
          firstName: 'Otro',
          lastName: 'Más',
        })
        .expect(409);
    });

    it('retirar al único arrendatario le quita el rol y su membresía pendiente', async () => {
      const leased = await propertyByUnit('102');
      const lessee = leased.occupants.find(
        ({ relation }) => relation === 'LESSEE',
      );
      await http()
        .delete(`${API}/tenant/occupants/${lessee?.id}`)
        .set(bearer(tokens.pinos))
        .expect(204);

      const luis = await dataSource
        .getRepository(User)
        .findOneByOrFail({ email: 'luis@censo.test' });
      expect(
        await dataSource.getRepository(Membership).countBy({ userId: luis.id }),
      ).toBe(0);

      await http()
        .patch(`${API}/tenant/properties/${leased.id}`)
        .set(bearer(tokens.pinos))
        .send({ coefficient: 0.75, occupancy: 'VACANT' })
        .expect(200);
    });

    it('el alta manual registra a un propietario y luego se editan sus datos', async () => {
      const property = await propertyByUnit('201');
      const { body: created } = await http()
        .post(`${API}/tenant/properties/${property.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({
          email: 'Marta@Censo.test',
          relation: 'OWNER',
          firstName: 'Marta',
          lastName: 'Ríos',
        })
        .expect(201);
      expect(created).toMatchObject({
        email: 'marta@censo.test',
        status: 'PENDING',
      });

      await http()
        .post(`${API}/tenant/properties/${property.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({
          email: 'marta@censo.test',
          relation: 'OWNER',
          firstName: 'M',
          lastName: 'R',
        })
        .expect(409);

      const { body: updated } = await http()
        .patch(`${API}/tenant/occupants/${created.id}`)
        .set(bearer(tokens.pinos))
        .send({
          firstName: 'Marta Lucía',
          lastName: 'Ríos',
          phone: '3009998877',
        })
        .expect(200);
      expect(updated).toMatchObject({
        firstName: 'Marta Lucía',
        phone: '3009998877',
      });
    });

    it('arrendatarios y residentes comparten el rol RESIDENTE: retirar una relación no lo quita si queda otra', async () => {
      const leased = await propertyByUnit('102');
      const ownerOccupied = await propertyByUnit('101');
      await http()
        .patch(`${API}/tenant/properties/${leased.id}`)
        .set(bearer(tokens.pinos))
        .send({ occupancy: 'LEASED' })
        .expect(200);

      const person = { firstName: 'Pablo', lastName: 'Mora' };
      const { body: lessee } = await http()
        .post(`${API}/tenant/properties/${leased.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({
          ...person,
          email: 'pablo@censo.test',
          relation: 'LESSEE',
          arrivalOn: '01/02/2025',
          kinship: 'HIJO',
        })
        .expect(400);
      expect(lessee.message).toBe('El parentesco solo aplica a residentes.');

      const { body: lesseeRelation } = await http()
        .post(`${API}/tenant/properties/${leased.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({
          ...person,
          email: 'pablo@censo.test',
          relation: 'LESSEE',
          arrivalOn: '01/02/2025',
          alternatePhone: '6017654321',
          birthDate: '1990-08-10',
        })
        .expect(201);
      expect(lesseeRelation).toMatchObject({
        relation: 'LESSEE',
        arrivalOn: '2025-02-01',
        alternatePhone: '6017654321',
        birthDate: '1990-08-10',
      });

      const { body: resident } = await http()
        .post(`${API}/tenant/properties/${ownerOccupied.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({
          ...person,
          email: 'pablo@censo.test',
          relation: 'RESIDENTE',
          kinship: 'hermano',
        })
        .expect(201);
      expect(resident).toMatchObject({
        relation: 'RESIDENT',
        kinship: 'SIBLING',
        arrivalOn: null,
      });
      expect((await propertyByUnit('101')).residents).toBe(1);

      const activeRoles = async () => {
        const user = await dataSource
          .getRepository(User)
          .findOneByOrFail({ email: 'pablo@censo.test' });
        const membership = await dataSource
          .getRepository(Membership)
          .findOneOrFail({
            where: { userId: user.id },
            relations: { roles: true },
          });
        return (membership.roles ?? [])
          .filter(({ status }) => status === RoleAssignmentStatus.Active)
          .map(({ role }) => role);
      };

      await http()
        .delete(`${API}/tenant/occupants/${resident.id}`)
        .set(bearer(tokens.pinos))
        .expect(204);
      expect(await activeRoles()).toEqual([MembershipRoleName.Residente]);

      await http()
        .patch(`${API}/tenant/properties/${leased.id}`)
        .set(bearer(tokens.pinos))
        .send({ occupancy: 'VACANT' })
        .expect(409);
      await http()
        .delete(`${API}/tenant/occupants/${lesseeRelation.id}`)
        .set(bearer(tokens.pinos))
        .expect(204);
      await http()
        .patch(`${API}/tenant/properties/${leased.id}`)
        .set(bearer(tokens.pinos))
        .send({ occupancy: 'VACANT' })
        .expect(200);

      const { body: vacantResident } = await http()
        .post(`${API}/tenant/properties/${leased.id}/occupants`)
        .set(bearer(tokens.pinos))
        .send({ ...person, email: 'pablo@censo.test', relation: 'RESIDENT' })
        .expect(409);
      expect(vacantResident.message).toBe(
        'Un inmueble desocupado no tiene residentes; cambia la ocupación antes de registrarlos.',
      );
    });

    it('registra la inmobiliaria del inmueble', async () => {
      const property = await propertyByUnit('101');
      const { body } = await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ agencyName: ' Inmobiliaria Andes ' })
        .expect(200);
      expect(body).toMatchObject({
        managedByAgency: true,
        agencyName: 'Inmobiliaria Andes',
      });

      await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ managedByAgency: false, agencyName: 'Otra' })
        .expect(400);
      const { body: cleared } = await http()
        .patch(`${API}/tenant/properties/${property.id}`)
        .set(bearer(tokens.pinos))
        .send({ managedByAgency: false })
        .expect(200);
      expect(cleared).toMatchObject({
        managedByAgency: false,
        agencyName: null,
      });
    });

    it('vehículos y mascotas: alta, placa única en el conjunto, edición, consulta y retiro', async () => {
      const first = await propertyByUnit('101');
      const second = await propertyByUnit('201');

      const { body: car } = await http()
        .post(`${API}/tenant/properties/${first.id}/vehicles`)
        .set(bearer(tokens.pinos))
        .send({
          kind: 'carro',
          brand: 'Mazda',
          color: 'Rojo',
          plate: 'abc-123',
        })
        .expect(201);
      expect(car).toMatchObject({
        kind: 'CAR',
        plate: 'ABC123',
        property: { section: '1', unit: '101' },
      });

      const { body: repeated } = await http()
        .post(`${API}/tenant/properties/${second.id}/vehicles`)
        .set(bearer(tokens.pinos))
        .send({ kind: 'MOTORCYCLE', plate: 'ABC 123' })
        .expect(409);
      expect(repeated.message).toBe(
        'La placa ABC123 ya está registrada en Torre 1 - Apartamento 101.',
      );
      await http()
        .post(`${API}/tenant/properties/${second.id}/vehicles`)
        .set(bearer(tokens.pinos))
        .send({ kind: 'MOTORCYCLE' })
        .expect(400);
      await http()
        .post(`${API}/tenant/properties/${second.id}/vehicles`)
        .set(bearer(tokens.pinos))
        .send({ kind: 'BICYCLE', color: 'Negro' })
        .expect(201);

      const { body: edited } = await http()
        .patch(`${API}/tenant/vehicles/${car.id}`)
        .set(bearer(tokens.pinos))
        .send({ kind: 'CAR', brand: 'Mazda', model: '2022', plate: 'ABC123' })
        .expect(200);
      expect(edited).toMatchObject({ model: '2022', color: null });

      const { body: found } = await http()
        .get(`${API}/tenant/census/vehicles?search=abc1`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(found.total).toBe(1);
      const { body: bicycles } = await http()
        .get(`${API}/tenant/census/vehicles?kind=BICYCLE`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(bicycles.items).toEqual([
        expect.objectContaining({ plate: null, color: 'Negro' }),
      ]);

      const { body: pet } = await http()
        .post(`${API}/tenant/properties/${first.id}/pets`)
        .set(bearer(tokens.pinos))
        .send({ kind: 'perro', breed: 'Criollo', name: 'Toby' })
        .expect(201);
      expect(pet).toMatchObject({ kind: 'DOG', quantity: 1 });
      await http()
        .post(`${API}/tenant/properties/${first.id}/pets`)
        .set(bearer(tokens.pinos))
        .send({ kind: 'FISH', quantity: 0 })
        .expect(400);
      const { body: pets } = await http()
        .get(`${API}/tenant/properties/${first.id}/pets`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(pets).toHaveLength(1);

      await http()
        .get(`${API}/tenant/census/pets`)
        .set(bearer(tokens.robles))
        .expect(200)
        .expect(({ body }) => expect(body.total).toBe(0));
      await http()
        .delete(`${API}/tenant/pets/${pet.id}`)
        .set(bearer(tokens.robles))
        .expect(404);
      await http()
        .delete(`${API}/tenant/pets/${pet.id}`)
        .set(bearer(tokens.pinos))
        .expect(204);
    });

    it('la carga masiva registra residentes, vehículos y mascotas, y reemplaza los de la unidad al repetirla', async () => {
      const csv = [
        'torre;apartamento;tipo_registro;inmobiliaria;nombres;apellidos;correo;celular;telefono_1;fecha_nacimiento;fecha_llegada;parentesco;clase_vehiculo;marca;placa;tipo_mascota;nombre_mascota;cantidad',
        'torre 2;201;RESIDENTE;SI;Lucas;Ríos;lucas@censo.test;3005556677;6014445566;12/06/2012;;HIJO;;;;;;',
        'torre 2;201;VEHICULO;;;;;;;;;;CAMIONETA;Toyota;JKL-456;;;',
        'torre 2;201;MASCOTA;;;;;;;;;;;;;GATO;Misu;2',
      ].join('\r\n');

      const { body } = await importCsv(
        'census/import',
        tokens.pinos,
        csv,
        'censo.csv',
      ).expect(200);
      expect(body).toEqual({ created: 1, updated: 0, vehicles: 1, pets: 1 });

      const unit = await propertyByUnit('201');
      expect(unit).toMatchObject({
        managedByAgency: true,
        residents: 1,
        occupancy: 'OWNER_OCCUPIED',
      });
      const vehiclesOf = async () =>
        (
          await http()
            .get(`${API}/tenant/properties/${unit.id}/vehicles`)
            .set(bearer(tokens.pinos))
            .expect(200)
        ).body as { kind: string; plate: string | null }[];
      expect(await vehiclesOf()).toEqual([
        expect.objectContaining({ kind: 'PICKUP_VAN', plate: 'JKL456' }),
      ]);

      const again = await importCsv(
        'census/import',
        tokens.pinos,
        csv,
        'censo.csv',
      ).expect(200);
      expect(again.body).toEqual({
        created: 0,
        updated: 1,
        vehicles: 1,
        pets: 1,
      });
      expect(await vehiclesOf()).toHaveLength(1);

      const { body: residents } = await http()
        .get(`${API}/tenant/census?relation=RESIDENT`)
        .set(bearer(tokens.pinos))
        .expect(200);
      expect(residents.items).toEqual([
        expect.objectContaining({
          email: 'lucas@censo.test',
          kinship: 'CHILD',
          birthDate: '2012-06-12',
          landlinePhone: '6014445566',
        }),
      ]);
    });
  });
});
