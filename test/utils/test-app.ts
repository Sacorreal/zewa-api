import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  SANCTION_FLOW_ROLE_GRANTS,
} from '../../src/migrations/1797500000000-SanctionFlow';
import { ROLE_SEED } from '../../src/migrations/1797100000000-RolesAndCapabilities';
import {
  PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  PSC_ROLE_GRANTS,
} from '../../src/migrations/1797700000000-PscFineCapabilities';
import {
  COUNCIL_SESSION_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  COUNCIL_SESSION_ROLE_GRANTS,
} from '../../src/migrations/1798600000000-CouncilSessions';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { LLM_OPTIONS, LlmProvider } from '../../src/shared/ai';
import { EmailProvider } from '../../src/shared/notifications/email/contracts/email-provider';
import { StorageProvider } from '../../src/shared/storage/contracts/storage-provider';
import {
  FakeLlmProvider,
  InMemoryEmailProvider,
  InMemoryStorageProvider,
} from './fakes';

/** Tablas del módulo, en orden seguro para vaciarlas entre suites. */
const TABLES = [
  'minimum_wages',
  'psc_conciliation_waiver_links',
  'psc_conciliations',
  'conciliation_stage_settings',
  'psc_evidence',
  'psc_incidents',
  'council_authority_settings',
  'ipa_batch_items',
  'ipa_batches',
  'sanction_judicial_rulings',
  'sanction_physical_notices',
  'sanction_notifications',
  'sanction_documents',
  'sanction_submissions',
  'sanction_attachments',
  'sanction_process_status_changes',
  'sanction_case_files',
  'sanction_resolution_sequences',
  'sanction_schedules',
  'ipa_fine_settings',
  'assembly_documents',
  'assembly_proxies',
  'assemblies',
  'audit_logs',
  'fine_assessments',
  'fine_classification_confirmations',
  'fine_classifications',
  'fine_schedules',
  'fine_schedule_proposals',
  'defense_decisions',
  'defense_analysis_revisions',
  'defense_analyses',
  'council_minutes_sequences',
  'council_minutes_uploads',
  'council_session_signers',
  'council_session_invitees',
  'council_session_convocations',
  'council_sessions',
  'member_signatures',
  'council_members',
  'council_settings',
  'auth_sessions',
  'invitations',
  'password_reset_tokens',
  'platform_documents',
  'proxy_authorizations',
  'role_assignment_contracts',
  'property_occupants',
  'property_vehicles',
  'property_pets',
  'sanction_processes',
  'sanction_process_sequences',
  'property_parkings',
  'properties',
  'tenant_documents',
  'membership_roles',
  'memberships',
  'tenants',
  'users',
];

export interface TestApp {
  app: INestApplication;
  dataSource: DataSource;
  email: InMemoryEmailProvider;
  storage: InMemoryStorageProvider;
  llm: FakeLlmProvider;
}

/**
 * Levanta la API completa contra la BD del ambiente `test` (`.env.test`),
 * con storage, correo y modelo de lenguaje en memoria. Las migraciones se aplican al arrancar.
 */
export async function createTestApp(): Promise<TestApp> {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Las pruebas e2e solo corren con NODE_ENV=test.');
  }
  Logger.overrideLogger(['error']);

  const email = new InMemoryEmailProvider();
  const storage = new InMemoryStorageProvider();
  const llm = new FakeLlmProvider();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailProvider)
    .useValue(email)
    .overrideProvider(StorageProvider)
    .useValue(storage)
    .overrideProvider(LlmProvider)
    .useValue(llm)
    .overrideProvider(LLM_OPTIONS)
    .useValue({
      provider: 'anthropic',
      model: 'modelo-de-prueba',
      requestTimeoutMs: 1_000,
    })
    .compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();

  const dataSource = app.get(DataSource);
  await resetDatabase(dataSource);
  return { app, dataSource, email, storage, llm };
}

/**
 * TRUNCATE no dispara los triggers por fila que protegen `audit_logs` ni las
 * asignaciones de roles. El catálogo de roles y capacidades es semilla de la
 * migración: no se trunca, se restaura.
 */
export async function resetDatabase(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    `TRUNCATE ${TABLES.map((table) => `"${table}"`).join(', ')} CASCADE`,
  );
  await restoreAuthorizationSeed(dataSource);
}

/** Capacidades de sistema que el administrador no recibe, según todas las migraciones. */
export const ADMINISTRATOR_EXCLUSIONS = [
  ...ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  ...PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  ...COUNCIL_SESSION_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
];

/** Reparto por rol de todas las migraciones (sin el administrador, que recibe el resto). */
const ROLE_GRANTS = [
  SANCTION_FLOW_ROLE_GRANTS,
  PSC_ROLE_GRANTS,
  COUNCIL_SESSION_ROLE_GRANTS,
].flatMap((grants) => Object.entries(grants));

/** Deja roles, capacidades y sus vínculos como los siembra la migración. */
export async function restoreAuthorizationSeed(
  dataSource: DataSource,
): Promise<void> {
  await dataSource.query(`DELETE FROM "role_capabilities"`);
  await dataSource.query(`DELETE FROM "capabilities" WHERE NOT "is_system"`);
  for (const { code, name, description } of ROLE_SEED) {
    await dataSource.query(
      `UPDATE "roles" SET "name" = $2, "description" = $3, "is_active" = true WHERE "code" = $1`,
      [code, name, description],
    );
  }
  await dataSource.query(
    `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT 'ADMINISTRADOR', "id" FROM "capabilities" WHERE "is_system" AND NOT ("key" = ANY($1))`,
    [ADMINISTRATOR_EXCLUSIONS],
  );
  for (const [role, keys] of ROLE_GRANTS) {
    await dataSource.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT $1, "id" FROM "capabilities" WHERE "key" = ANY($2) ON CONFLICT DO NOTHING`,
      [role, keys],
    );
  }
}
