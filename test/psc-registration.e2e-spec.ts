import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { DataSource } from 'typeorm';
import { bootstrapSuperAdmin } from '../src/cli/superadmin-bootstrap';
import { FineSchedule } from '../src/modules/fine-assessment/entities/fine-schedule.entity';
import { pscRule } from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import { PscFineCaseSource } from '../src/modules/psc-flow/sources/psc-fine-case.source';
import { Tenant } from '../src/modules/tenants/entities/tenant.entity';
import {
  Membership,
  MembershipStatus,
} from '../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../src/shared/security/password-hasher';
import { todayInColombia } from '../src/utils/colombia-date';
import type {
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './utils/fakes';
import type { StructureBody } from './utils/structure';
import { createTestApp } from './utils/test-app';

const API = '/api/v1';
const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'Clave-Administrador-2026';
const PERSON_PASSWORD = 'Clave-Persona-2026';
const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
  code: 'PIN',
};
const ROBLES = {
  name: 'Conjunto Los Robles',
  taxId: '800197268-4',
  administratorEmail: 'admin@robles.test',
  code: 'ROB',
};
const OWNERS = {
  '101': { firstName: 'Ana', lastName: 'Gómez', email: 'ana@pinos.test' },
  '102': { firstName: 'Luis', lastName: 'Pérez', email: 'luis@pinos.test' },
  '103': { firstName: 'Marta', lastName: 'Ríos', email: 'marta@pinos.test' },
} as const;
const LESSEE = {
  firstName: 'Pedro',
  lastName: 'Silva',
  email: 'pedro@pinos.test',
};
const AUTHORITY = {
  document: 'Reglamento de Propiedad Horizontal',
  article: '45',
  numeral: '3',
};

interface UnitBody {
  monthlyFee: number | null;
  requirements: { ready: boolean; missing: { requirement: string }[] };
  respondents: {
    capacity: string;
    people: { membershipId: string; name: string }[];
    warning: string | null;
  };
  occupants: { membershipId: string; name: string; relation: string }[];
  previousCases: { id: string }[];
}

interface PscCaseBody {
  process: { id: string; code: string; status: string };
  editable: boolean;
  incident: {
    timeLabel: string;
    place: string;
    reportSourceLabel: string;
    affectedParty: { membershipId: string | null; name: string } | null;
    councilAuthority: { text: string };
  };
  respondents: { capacity: string };
  evidence: { id: string; kind: string; description: string }[];
  history: { toStatus: string; reason: string | null }[];
  audit: { action: string }[];
}

describe('Flujo PSC: registro del hecho (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let email: InMemoryEmailProvider;
  let storage: InMemoryStorageProvider;
  let rootToken: string;
  let admin: string;
  let council: string;
  let tenantId: string;
  const units: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const PSC = `${API}/tenant/psc-cases`;

  const incident = (changes: Record<string, unknown> = {}) => ({
    occurredOn: '2026-11-18',
    timeKind: 'RANGE',
    timeFrom: '01:00',
    timeTo: '03:00',
    place: 'Balcón del apartamento',
    reportSource: 'SECURITY',
    reporterName: 'Jorge Vigilante',
    reporterContact: '300 000 0000',
    offenderCapacity: 'LESSEE',
    description:
      'Entre la 1:00 y las 3:00 a. m. se reportó música a alto volumen; el vigilante dejó constancia en la minuta.',
    ...changes,
  });

  const caseOf = async (processId: string, token = admin) =>
    (await http().get(`${PSC}/${processId}`).set(bearer(token)).expect(200))
      .body as PscCaseBody;

  const unitOf = async (unit: string) =>
    (
      await http()
        .get(`${PSC}/units/${units[unit]}`)
        .set(bearer(admin))
        .expect(200)
    ).body as UnitBody;

  const createClient = async (client: typeof PINOS) => {
    await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail)
      .field('code', client.code)
      .attach(
        'structure',
        Buffer.from('torre;apartamento\n3;101\n3;102\n3;103'),
        { filename: 'estructura.csv', contentType: 'text/csv' },
      )
      .expect(201);
    await http()
      .post(`${API}/auth/invitations/accept`)
      .send({
        token: email.lastTokenFor(client.administratorEmail),
        password: ADMIN_PASSWORD,
      })
      .expect(200);
    return (
      await http()
        .post(`${API}/auth/login/administrator`)
        .send({ nit: client.taxId, password: ADMIN_PASSWORD })
        .expect(200)
    ).body.tokens.accessToken as string;
  };

  const sessionOf = async (userEmail: string) => {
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
    const { body } = await http()
      .post(`${API}/auth/login/resident`)
      .send({ email: userEmail, password: PERSON_PASSWORD })
      .expect(200);
    return body.tokens.accessToken as string;
  };

  const uploadEvidence = async (
    processId: string,
    file: { fileName: string; contentType: string; body: Buffer },
    details = {
      kind: 'SECURITY_LOG',
      description: 'Minuta del 18 de noviembre, folio 23',
    },
  ) => {
    const { body: target } = await http()
      .post(`${PSC}/${processId}/evidence`)
      .set(bearer(admin))
      .send({
        ...details,
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.body.length,
      })
      .expect(201);
    storage.putDirect(target.uploadUrl as string, file.body, file.contentType);
    await http()
      .post(`${PSC}/${processId}/evidence/${target.id}/confirm`)
      .set(bearer(admin))
      .expect(204);
    return target.id as string;
  };

  beforeAll(async () => {
    ({ app, dataSource, email, storage } = await createTestApp());
    await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
    rootToken = (await http().post(`${API}/auth/login`).send(ROOT).expect(200))
      .body.tokens.accessToken as string;
    admin = await createClient(PINOS);
    ({ id: tenantId } = await dataSource
      .getRepository(Tenant)
      .findOneByOrFail({ code: PINOS.code }));

    const { body: structure } = await http()
      .get(`${API}/tenant/structure`)
      .set(bearer(admin))
      .expect(200);
    for (const { id, unit } of (structure as StructureBody).sections[0].units) {
      units[unit] = id;
    }
    for (const [unit, owner] of Object.entries(OWNERS)) {
      await http()
        .post(`${API}/tenant/properties/${units[unit]}/occupants`)
        .set(bearer(admin))
        .send({ ...owner, relation: 'OWNER' })
        .expect(201);
    }
    await http()
      .patch(`${API}/tenant/properties/${units['101']}`)
      .set(bearer(admin))
      .send({ monthlyFee: 300_000, occupancy: 'LEASED' })
      .expect(200);
    await http()
      .post(`${API}/tenant/properties/${units['101']}/occupants`)
      .set(bearer(admin))
      .send({ ...LESSEE, relation: 'LESSEE' })
      .expect(201);
    await http()
      .patch(`${API}/tenant/properties/${units['102']}`)
      .set(bearer(admin))
      .send({ occupancy: 'LEASED' })
      .expect(200);

    // Consejo: Marta (propietaria del 103) acepta la presidencia.
    const { body: candidates } = await http()
      .get(`${API}/tenant/council/candidates?propertyId=${units['103']}`)
      .set(bearer(admin))
      .expect(200);
    await http()
      .post(`${API}/tenant/council`)
      .set(bearer(admin))
      .send({ occupantId: candidates[0].occupantId, role: 'PRESIDENTE' })
      .expect(201);
    await email.waitForSent(email.sent.length);
    await http()
      .post(`${API}/council/acceptance/accept`)
      .send({ token: email.lastTokenFor(OWNERS['103'].email) })
      .expect(200);
    council = await sessionOf(OWNERS['103'].email);
  });

  afterAll(async () => {
    await app.close();
  });

  it('indica qué configuración falta y no abre el proceso sin ella (CA-06)', async () => {
    const requirements = (
      await http().get(`${PSC}/requirements`).set(bearer(admin)).expect(200)
    ).body as UnitBody['requirements'];
    expect(requirements.ready).toBe(false);
    expect(requirements.missing.map(({ requirement }) => requirement)).toEqual([
      'TENANT_CITY',
      'FINE_SCHEDULE',
      'COUNCIL_AUTHORITY',
    ]);

    const { body } = await http()
      .post(PSC)
      .set(bearer(admin))
      .send({ ...incident(), propertyId: units['101'] })
      .expect(409);
    expect(body.message).toEqual(
      expect.arrayContaining([
        expect.stringContaining('ciudad'),
        expect.stringContaining('tabla de tasación'),
        expect.stringContaining('facultad sancionatoria'),
      ]),
    );
  });

  it('el administrador registra la facultad del Consejo; el Consejo solo la consulta', async () => {
    await http()
      .patch(`${API}/tenant/profile`)
      .set(bearer(admin))
      .field('name', PINOS.name)
      .field('address', 'Calle 1 # 2-3')
      .field('city', 'Bogotá')
      .field('phone', '601 555 1234')
      .field('contactEmail', 'administracion@pinos.test')
      .expect(200);
    await http()
      .put(`${API}/tenant/sanction-settings/council-authority`)
      .set(bearer(council))
      .send(AUTHORITY)
      .expect(403);
    const { body } = await http()
      .put(`${API}/tenant/sanction-settings/council-authority`)
      .set(bearer(admin))
      .send(AUTHORITY)
      .expect(200);
    expect(body.text).toBe(
      'Reglamento de Propiedad Horizontal, artículo 45, numeral 3',
    );
    const { body: read } = await http()
      .get(`${API}/tenant/sanction-settings/council-authority`)
      .set(bearer(council))
      .expect(200);
    expect(read.basis).toEqual(AUTHORITY);

    await dataSource.getRepository(FineSchedule).save({
      tenantId,
      assemblyId: null,
      version: 1,
      rules: [pscRule()],
      sourceFingerprints: [],
      proposalId: null,
      justification: null,
      confirmedById: (
        await dataSource
          .getRepository(User)
          .findOneByOrFail({ email: PINOS.administratorEmail })
      ).id,
    });
    const { body: ready } = await http()
      .get(`${PSC}/requirements`)
      .set(bearer(admin))
      .expect(200);
    expect(ready).toEqual({ ready: true, missing: [] });
  });

  it('calcula los responsables desde el censo y exige la cuota de la unidad', async () => {
    const leased = await unitOf('101');
    expect(leased.respondents.capacity).toBe('LESSEE');
    expect(leased.respondents.people.map(({ name }) => name)).toEqual([
      'Pedro Silva',
    ]);
    expect(leased.respondents.warning).toBeNull();
    expect(leased.occupants).toHaveLength(2);

    const withoutLessees = await unitOf('102');
    expect(withoutLessees.respondents.capacity).toBe('OWNER');
    expect(withoutLessees.respondents.warning).toBe('LEASED_WITHOUT_LESSEES');
    expect(withoutLessees.requirements.missing).toEqual([
      expect.objectContaining({ requirement: 'MONTHLY_FEE' }),
    ]);

    const { body } = await http()
      .post(PSC)
      .set(bearer(admin))
      .send({ ...incident(), propertyId: units['102'] })
      .expect(409);
    expect(body.missing).toEqual(['MONTHLY_FEE']);
  });

  it('valida la fecha, la hora y la parte afectada', async () => {
    const tomorrow = new Date(`${todayInColombia()}T12:00:00-05:00`);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const future = tomorrow.toISOString().slice(0, 10);
    for (const changes of [
      { occurredOn: future },
      { timeKind: 'EXACT', timeFrom: null, timeTo: null },
      { reportSource: 'OTHER' },
      { affectedPartyName: 'Vecina del 102' },
    ]) {
      await http()
        .post(PSC)
        .set(bearer(admin))
        .send({ ...incident(changes), propertyId: units['101'] })
        .expect(400);
    }
    await http()
      .post(PSC)
      .set(bearer(council))
      .send({ ...incident(), propertyId: units['101'] })
      .expect(403);
  });

  describe('expediente en REGISTRO', () => {
    let processId: string;
    let affectedId: string;

    it('registra el hecho con su código y la facultad vigente', async () => {
      affectedId = (await unitOf('103')).occupants[0].membershipId;
      const { body } = await http()
        .post(PSC)
        .set(bearer(admin))
        .send({
          ...incident({ affectedPartyMembershipId: affectedId }),
          propertyId: units['101'],
        })
        .expect(201);
      processId = body.id as string;
      expect(body.code).toBe(`PIN-PSC-3101-${todayInColombia().slice(0, 4)}-1`);

      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('REGISTERED');
      expect(detail.editable).toBe(true);
      expect(detail.incident.timeLabel).toBe(
        'entre la 1:00 a. m. y las 3:00 a. m.',
      );
      expect(detail.incident.reportSourceLabel).toBe(
        'el personal de vigilancia',
      );
      expect(detail.incident.affectedParty).toEqual({
        membershipId: affectedId,
        name: 'Marta Ríos',
        email: OWNERS['103'].email,
      });
      expect(detail.incident.councilAuthority.text).toContain('artículo 45');
      expect(detail.respondents.capacity).toBe('LESSEE');
      expect(detail.audit.map(({ action }) => action)).toEqual(
        expect.arrayContaining([
          'SANCTION_PROCESS_CREATED',
          'PSC_CASE_REGISTERED',
        ]),
      );

      // El Consejo consulta la ficha en solo lectura.
      await caseOf(processId, council);
      await http()
        .put(`${PSC}/${processId}`)
        .set(bearer(council))
        .send(incident())
        .expect(403);
    });

    it('carga pruebas con tipo y descripción, también audio, y las quita en registro', async () => {
      await http()
        .post(`${PSC}/${processId}/evidence`)
        .set(bearer(admin))
        .send({
          kind: 'OTHER',
          description: 'Ejecutable',
          fileName: 'virus.exe',
          contentType: 'application/x-msdownload',
          sizeBytes: 10,
        })
        .expect(400);

      const minuteId = await uploadEvidence(processId, {
        fileName: 'minuta.pdf',
        contentType: 'application/pdf',
        body: Buffer.from('%PDF-1.4 minuta'),
      });
      const audioId = await uploadEvidence(
        processId,
        {
          fileName: 'ruido.mp3',
          contentType: 'audio/mpeg',
          body: Buffer.from('ID3 audio'),
        },
        { kind: 'VIDEO_AUDIO', description: 'Grabación del ruido' },
      );
      await http()
        .patch(`${PSC}/${processId}/evidence/${audioId}`)
        .set(bearer(admin))
        .send({ kind: 'VIDEO_AUDIO', description: 'Grabación desde el 102' })
        .expect(204);

      let detail = await caseOf(processId);
      expect(detail.evidence).toEqual([
        expect.objectContaining({ id: minuteId, kind: 'SECURITY_LOG' }),
        expect.objectContaining({
          id: audioId,
          description: 'Grabación desde el 102',
        }),
      ]);

      await http()
        .delete(`${PSC}/${processId}/evidence/${audioId}`)
        .set(bearer(admin))
        .expect(204);
      detail = await caseOf(processId);
      expect(detail.evidence.map(({ id }) => id)).toEqual([minuteId]);
    });

    it('entrega al tasador el hecho, las pruebas y los responsables', async () => {
      const caseFile = await app
        .get(PscFineCaseSource)
        .load(tenantId, processId);
      const lessee = (await unitOf('101')).respondents.people[0];
      expect(caseFile).toEqual(
        expect.objectContaining({
          type: 'PSC',
          occurredOn: '2026-11-18',
          assemblyId: null,
          monthlyFee: 300_000,
          fallbackRule: null,
          respondentIds: [lessee.membershipId],
          hasAffectedParty: true,
          precedents: [],
          successiveAmounts: [],
          allegation: expect.stringContaining('música a alto volumen'),
        }),
      );
      expect(caseFile!.evidence).toHaveLength(1);
      expect((await caseFile!.evidence[0].read()).toString()).toContain(
        'minuta',
      );
    });

    it('edita el hecho mientras está en registro', async () => {
      await http()
        .put(`${PSC}/${processId}`)
        .set(bearer(admin))
        .send(
          incident({
            timeKind: 'EXACT',
            timeFrom: '15:00',
            timeTo: null,
            place: 'Parqueadero de visitantes',
            affectedPartyName: 'Vecina del 102',
            affectedPartyEmail: 'vecina@pinos.test',
          }),
        )
        .expect(204);
      const detail = await caseOf(processId);
      expect(detail.incident.place).toBe('Parqueadero de visitantes');
      expect(detail.incident.timeLabel).toBe('a las 3:00 p. m.');
      expect(detail.incident.affectedParty).toEqual({
        membershipId: null,
        name: 'Vecina del 102',
        email: 'vecina@pinos.test',
      });
      expect(detail.audit.map(({ action }) => action)).toContain(
        'PSC_CASE_UPDATED',
      );
    });

    it('otro conjunto no ve ni modifica el expediente (CA-09)', async () => {
      const robles = await createClient(ROBLES);
      await http().get(`${PSC}/${processId}`).set(bearer(robles)).expect(404);
      await http()
        .post(`${PSC}/${processId}/void`)
        .set(bearer(robles))
        .send({ reason: 'Intento ajeno' })
        .expect(404);
    });

    it('se anula con motivo y su número no se reutiliza (CA-08)', async () => {
      await http()
        .post(`${PSC}/${processId}/void`)
        .set(bearer(admin))
        .send({ reason: '' })
        .expect(400);
      await http()
        .post(`${PSC}/${processId}/void`)
        .set(bearer(admin))
        .send({ reason: 'El hecho ocurrió en otra unidad.' })
        .expect(204);

      const detail = await caseOf(processId);
      expect(detail.process.status).toBe('VOIDED');
      expect(detail.editable).toBe(false);
      expect(detail.history).toEqual([
        expect.objectContaining({
          toStatus: 'VOIDED',
          reason: 'El hecho ocurrió en otra unidad.',
        }),
      ]);

      await http()
        .put(`${PSC}/${processId}`)
        .set(bearer(admin))
        .send(incident())
        .expect(409);
      await http()
        .post(`${PSC}/${processId}/void`)
        .set(bearer(admin))
        .send({ reason: 'Otra vez' })
        .expect(409);
      await http()
        .post(`${PSC}/${processId}/evidence`)
        .set(bearer(admin))
        .send({
          kind: 'PHOTO',
          description: 'Foto',
          fileName: 'foto.png',
          contentType: 'image/png',
          sizeBytes: 10,
        })
        .expect(409);
      await expect(
        dataSource.query(
          `UPDATE "psc_incidents" SET "place" = 'X' WHERE "sanction_process_id" = $1`,
          [processId],
        ),
      ).rejects.toThrow(/registro/);
      await expect(
        dataSource.query(
          `DELETE FROM "sanction_attachments" WHERE "sanction_process_id" = $1`,
          [processId],
        ),
      ).rejects.toThrow(/no se modifica ni se elimina/);

      const { body: next } = await http()
        .post(PSC)
        .set(bearer(admin))
        .send({ ...incident(), propertyId: units['101'] })
        .expect(201);
      expect(next.code).toMatch(/-2$/);
    });
  });
});
