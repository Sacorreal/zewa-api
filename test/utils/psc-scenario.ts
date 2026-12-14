import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { bootstrapSuperAdmin } from '../../src/cli/superadmin-bootstrap';
import { FineSchedule } from '../../src/modules/fine-assessment/entities/fine-schedule.entity';
import type { FineRule } from '../../src/modules/fine-assessment/rules/fine-rule';
import { Tenant } from '../../src/modules/tenants/entities/tenant.entity';
import {
  Membership,
  MembershipStatus,
} from '../../src/modules/users/entities/membership.entity';
import { User, UserStatus } from '../../src/modules/users/entities/user.entity';
import { PasswordHasher } from '../../src/shared/security/password-hasher';
import type { StructureBody } from './structure';
import { createTestApp } from './test-app';

export const API = '/api/v1';
export const PSC = `${API}/tenant/psc-cases`;
export const processBase = (processId: string) =>
  `${API}/tenant/sanction-processes/${processId}`;

const ROOT = { email: 'root@zewa.test', password: 'clave-superadmin-segura' };
const ADMIN_PASSWORD = 'Clave-Administrador-2026';
const PERSON_PASSWORD = 'Clave-Persona-2026';

export const COUNCIL_EMAIL = 'consejo@pinos.test';
export const PINOS = {
  name: 'Conjunto Los Pinos',
  taxId: '900.123.456-8',
  administratorEmail: 'admin@pinos.test',
  code: 'PIN',
};
export const ROBLES = {
  name: 'Conjunto Los Robles',
  taxId: '800197268-4',
  administratorEmail: 'admin@robles.test',
  code: 'ROB',
};
export const OWNER = {
  firstName: 'Ana',
  lastName: 'Gómez',
  email: 'ana@pinos.test',
};
export const LESSEE = {
  firstName: 'Pedro',
  lastName: 'Silva',
  email: 'pedro@pinos.test',
};
export const COUNCILLOR = {
  firstName: 'Marta',
  lastName: 'Ríos',
  email: 'marta@pinos.test',
};
export const ACCOUNTANT = {
  firstName: 'Carolina',
  lastName: 'Mejía',
  email: 'carolina@pinos.test',
};
export const COMMITTEE_MEMBER = {
  firstName: 'Lucía',
  lastName: 'Paredes',
  email: 'lucia@pinos.test',
};
export const MONTHLY_FEE = 300_000;

type Person = { firstName: string; lastName: string; email: string };

/** Hecho de referencia: lo reporta la vigilancia (su nombre nunca sale en los actos). */
export const INCIDENT = {
  occurredOn: '2026-11-18',
  timeKind: 'EXACT',
  timeFrom: '23:30',
  place: 'Balcón del apartamento',
  reportSource: 'SECURITY',
  reporterName: 'Jorge Vigilante',
  offenderCapacity: 'LESSEE',
  description:
    'A las 11:30 p. m. se reportó música a alto volumen; el vigilante dejó constancia en la minuta.',
};

interface RunBody {
  id: string;
  status: string;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * Conjunto Los Pinos listo para tramitar procesos de convivencia: unidad 3-101
 * arrendada (propietaria Ana, arrendatario Pedro, cuota de $ 300.000), Marta
 * en la presidencia del Consejo con sesión, correo del Consejo, ciudad, facultad
 * sancionatoria, un documento de contexto y la tabla de tasación con `rules`
 * (se guarda directo: la etapa de conciliación aún no se habilita). Los
 * Robles es otro conjunto, para verificar el aislamiento.
 */
export async function createPscScenario(rules: FineRule[]) {
  const testApp = await createTestApp();
  const { dataSource, email, storage, llm } = testApp;
  const app = testApp.app as INestApplication<App>;
  const http = () => request(app.getHttpServer());

  const createClient = async (client: typeof PINOS) => {
    await http()
      .post(`${API}/admin/clients`)
      .set(bearer(rootToken))
      .field('name', client.name)
      .field('taxId', client.taxId)
      .field('administratorEmail', client.administratorEmail)
      .field('code', client.code)
      .attach('structure', Buffer.from('torre;apartamento\n3;101\n3;102'), {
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
    return (
      await http()
        .post(`${API}/auth/login/administrator`)
        .send({ nit: client.taxId, password: ADMIN_PASSWORD })
        .expect(200)
    ).body.tokens.accessToken as string;
  };

  /** Activa por BD la cuenta de una persona del censo e inicia su sesión. */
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

  await bootstrapSuperAdmin(ROOT, dataSource, new PasswordHasher());
  const rootToken = (
    await http().post(`${API}/auth/login`).send(ROOT).expect(200)
  ).body.tokens.accessToken as string;
  const admin = await createClient(PINOS);
  const otherAdmin = await createClient(ROBLES);
  const { id: tenantId } = await dataSource
    .getRepository(Tenant)
    .findOneByOrFail({ code: PINOS.code });

  const { body: structure } = await http()
    .get(`${API}/tenant/structure`)
    .set(bearer(admin))
    .expect(200);
  const [unit101, unit102] = (structure as StructureBody).sections[0].units;
  const unitId = unit101.id;
  await http()
    .post(`${API}/tenant/properties/${unitId}/occupants`)
    .set(bearer(admin))
    .send({ ...OWNER, relation: 'OWNER' })
    .expect(201);
  await http()
    .patch(`${API}/tenant/properties/${unitId}`)
    .set(bearer(admin))
    .send({ monthlyFee: MONTHLY_FEE, occupancy: 'LEASED' })
    .expect(200);
  await http()
    .post(`${API}/tenant/properties/${unitId}/occupants`)
    .set(bearer(admin))
    .send({ ...LESSEE, relation: 'LESSEE' })
    .expect(201);

  // Consejo: Marta (propietaria del 102) acepta la presidencia.
  await http()
    .post(`${API}/tenant/properties/${unit102.id}/occupants`)
    .set(bearer(admin))
    .send({ ...COUNCILLOR, relation: 'OWNER' })
    .expect(201);
  const { body: candidates } = await http()
    .get(`${API}/tenant/council/candidates?propertyId=${unit102.id}`)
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
    .send({ token: email.lastTokenFor(COUNCILLOR.email) })
    .expect(200);
  const council = await sessionOf(COUNCILLOR.email);
  await http()
    .put(`${API}/tenant/council/settings`)
    .set(bearer(admin))
    .send({ notificationEmail: COUNCIL_EMAIL })
    .expect(200);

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
    .set(bearer(admin))
    .send({
      document: 'Reglamento de Propiedad Horizontal',
      article: '45',
      numeral: '3',
    })
    .expect(200);
  await http()
    .post(`${API}/tenant/documents`)
    .set(bearer(admin))
    .field('name', 'Manual de convivencia')
    .attach('file', Buffer.from('%PDF-1.7 manual'), {
      filename: 'manual.pdf',
      contentType: 'application/pdf',
    })
    .expect(201);
  await dataSource.getRepository(FineSchedule).save({
    tenantId,
    assemblyId: null,
    version: 1,
    rules,
    sourceFingerprints: [],
    proposalId: null,
    justification: null,
    confirmedById: (
      await dataSource
        .getRepository(User)
        .findOneByOrFail({ email: PINOS.administratorEmail })
    ).id,
  });

  /** Registra el hecho de referencia en la unidad 3-101. */
  const register = async () => {
    const { body } = await http()
      .post(PSC)
      .set(bearer(admin))
      .send({ ...INCIDENT, propertyId: unitId })
      .expect(201);
    return body.id as string;
  };

  const uploadEvidence = async (processId: string) => {
    const file = Buffer.from('%PDF-1.4 minuta de vigilancia');
    const { body: target } = await http()
      .post(`${PSC}/${processId}/evidence`)
      .set(bearer(admin))
      .send({
        kind: 'SECURITY_LOG',
        description: 'Minuta del 18 de noviembre, folio 23',
        fileName: 'minuta.pdf',
        contentType: 'application/pdf',
        sizeBytes: file.length,
      })
      .expect(201);
    storage.putDirect(target.uploadUrl as string, file, 'application/pdf');
    await http()
      .post(`${PSC}/${processId}/evidence/${target.id}/confirm`)
      .set(bearer(admin))
      .expect(204);
  };

  /** Pide la clasificación al agente y espera a que termine. */
  const classify = async <T extends RunBody>(
    processId: string,
    token = admin,
  ) => {
    const { body } = await http()
      .post(`${processBase(processId)}/fine-classifications`)
      .set(bearer(token))
      .expect(202);
    const deadline = Date.now() + 10_000;
    for (;;) {
      const { body: run } = await http()
        .get(`${processBase(processId)}/fine-classifications/${body.id}`)
        .set(bearer(token))
        .expect(200);
      if ((run as RunBody).status !== 'RUNNING') return run as T;
      if (Date.now() > deadline) throw new Error('El agente no terminó');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  /** El Consejo clasifica a mano (sin propuesta del agente), con justificación. */
  const classifyManually = (processId: string, conductKey: string) =>
    http()
      .post(`${PSC}/${processId}/classification`)
      .set(bearer(council))
      .send({
        conductKey,
        modifierKeys: [],
        justification: 'Clasificación manual del Consejo.',
      })
      .expect(204);

  /** Vincula a una persona con un rol manual; devuelve su membresía. */
  const linkMember = async (
    person: Person,
    role: string,
    fields: Record<string, string> = {},
  ) => {
    const call = http()
      .post(`${API}/tenant/members`)
      .set(bearer(admin))
      .field('email', person.email)
      .field('firstName', person.firstName)
      .field('lastName', person.lastName)
      .field('role', role);
    for (const [name, value] of Object.entries(fields)) call.field(name, value);
    const { body } = await call.expect(201);
    return body.id as string;
  };

  /** Vincula a la contadora del conjunto (rol CONTADOR) e inicia su sesión. */
  const accountantSession = async () => {
    await linkMember(ACCOUNTANT, 'CONTADOR', {
      counterpartyType: 'PERSON',
      counterpartyName: 'Carolina Mejía',
      contractSubject: 'Contabilidad del conjunto',
    });
    return sessionOf(ACCOUNTANT.email);
  };

  const sentTo = (address: string) =>
    email.sent.filter(({ to }) => to.includes(address));

  return {
    app,
    dataSource,
    email,
    storage,
    llm,
    http,
    admin,
    otherAdmin,
    council,
    tenantId,
    unitId,
    register,
    uploadEvidence,
    classify,
    classifyManually,
    accountantSession,
    linkMember,
    sessionOf,
    sentTo,
  };
}

export type PscScenario = Awaited<ReturnType<typeof createPscScenario>>;
