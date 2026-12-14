import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sesiones del Consejo, parte 1 (REGISTRO-SESIONES-CONSEJO, P1):
 * - Capacidades `council.sessions.view` y `council.sessions.manage`.
 *   Gestionar las sesiones (convocar, cargar el acta, pedir firmas) es solo
 *   del Consejo; el administrador únicamente las consulta.
 * - `council_minutes_sequences`: consecutivo anual de las actas y
 *   configuración de su número inicial.
 */
export const COUNCIL_SESSION_CAPABILITY_SEED = [
  [
    'council.sessions.view',
    'council',
    'Consultar las sesiones del Consejo',
    'Ver las sesiones del Consejo de administración, sus convocatorias, actas y firmas, y el consecutivo de las actas.',
  ],
  [
    'council.sessions.manage',
    'council',
    'Gestionar las sesiones del Consejo',
    'Crear sesiones del Consejo, convocarlas, cargar el acta, solicitar las firmas y configurar el consecutivo de las actas.',
  ],
] as const;

/** Gestionar las sesiones es del Consejo, no del administrador. */
export const COUNCIL_SESSION_ADMINISTRATOR_EXCLUDED_CAPABILITIES: readonly string[] =
  ['council.sessions.manage'];

export const COUNCIL_SESSION_ROLE_GRANTS: Record<string, readonly string[]> = {
  ADMINISTRADOR: ['council.sessions.view'],
  CONSEJO_ADMINISTRACION: ['council.sessions.view', 'council.sessions.manage'],
};

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const keyList = (keys: readonly string[]) => keys.map(quote).join(', ');

export class CouncilSessions1798600000000 implements MigrationInterface {
  name = 'CouncilSessions1798600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "council_minutes_sequences" ("tenant_id" uuid NOT NULL, "year" integer NOT NULL, "last_number" integer NOT NULL, CONSTRAINT "CHK_council_minutes_sequences_last_number" CHECK ("last_number" >= 0), CONSTRAINT "PK_council_minutes_sequences" PRIMARY KEY ("tenant_id", "year"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_minutes_sequences" ADD CONSTRAINT "FK_council_minutes_sequences_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    const values = COUNCIL_SESSION_CAPABILITY_SEED.map(
      ([key, domain, name, description]) =>
        `(${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
    ).join(', ');
    await queryRunner.query(
      `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES ${values}`,
    );
    for (const [role, keys] of Object.entries(COUNCIL_SESSION_ROLE_GRANTS)) {
      await queryRunner.query(
        `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT ${quote(role)}, "id" FROM "capabilities" WHERE "key" IN (${keyList(keys)}) ON CONFLICT DO NOTHING`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = COUNCIL_SESSION_CAPABILITY_SEED.map(([key]) => key);
    // `capabilities_guard` impide borrar las de sistema: se suspende solo para revertir.
    await queryRunner.query(`ALTER TABLE "capabilities" DISABLE TRIGGER USER`);
    await queryRunner.query(
      `DELETE FROM "capabilities" WHERE "key" IN (${keyList(keys)})`,
    );
    await queryRunner.query(`ALTER TABLE "capabilities" ENABLE TRIGGER USER`);

    await queryRunner.query(
      `ALTER TABLE "council_minutes_sequences" DROP CONSTRAINT "FK_council_minutes_sequences_tenant"`,
    );
    await queryRunner.query(`DROP TABLE "council_minutes_sequences"`);
  }
}
