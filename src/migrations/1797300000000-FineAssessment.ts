import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Capacidades del agente tasador de multas. Se otorgan a ADMINISTRADOR, que
 * recibe todas las de sistema.
 */
export const FINE_CAPABILITY_SEED = [
  [
    'fines.view',
    'sanctions',
    'Consultar la tasación de multas',
    'Consultar la tabla de tasación, sus versiones y el desglose del valor de cada proceso.',
  ],
  [
    'fines.schedule.manage',
    'sanctions',
    'Gestionar la tabla de tasación',
    'Pedir la propuesta del agente tasador y confirmar versiones de la tabla de tasación.',
  ],
  [
    'fines.classification.manage',
    'sanctions',
    'Clasificar conductas de convivencia',
    'Pedir la clasificación del agente y confirmar la conducta, los agravantes y los atenuantes de un proceso PSC.',
  ],
] as const;

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

const FK = (table: string, name: string, column: string, target: string) =>
  `ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`;

/**
 * Agente tasador de multas:
 * - `fine_schedule_proposals` y `fine_classifications`: ejecuciones del
 *   agente (un `RUNNING` por alcance o proceso; inmutables al terminar).
 * - `fine_schedules`: versiones confirmadas de la tabla de tasación (del
 *   conjunto o de una asamblea); solo se insertan.
 * - `fine_classification_confirmations` y `fine_assessments`: conducta
 *   confirmada y valor fijado, uno por proceso; solo se insertan.
 */
export class FineAssessment1797300000000 implements MigrationInterface {
  name = 'FineAssessment1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."fine_agent_run_status" AS ENUM('RUNNING', 'COMPLETED', 'FAILED')`,
    );

    const runColumns = `"tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "status" "public"."fine_agent_run_status" NOT NULL DEFAULT 'RUNNING', "sources" jsonb, "provider" character varying(32), "model" character varying(100), "input_tokens" integer, "output_tokens" integer, "failure_reason" text, "requested_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "completed_at" TIMESTAMP WITH TIME ZONE`;

    // Propuestas del agente.
    await queryRunner.query(
      `CREATE TABLE "fine_schedule_proposals" (${runColumns}, "assembly_id" uuid, "proposal" jsonb, CONSTRAINT "PK_b8dba65913b34b8bf5fcf7b706f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6ccc38101ef3abd0887db70479" ON "fine_schedule_proposals" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fine_schedule_proposals_scope" ON "fine_schedule_proposals" ("tenant_id", "assembly_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_schedule_proposals_running_tenant" ON "fine_schedule_proposals" ("tenant_id") WHERE "status" = 'RUNNING' AND "assembly_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_schedule_proposals_running_assembly" ON "fine_schedule_proposals" ("tenant_id", "assembly_id") WHERE "status" = 'RUNNING' AND "assembly_id" IS NOT NULL`,
    );
    await queryRunner.query(
      FK('fine_schedule_proposals', 'tenant', 'tenant_id', 'tenants'),
    );
    await queryRunner.query(
      FK('fine_schedule_proposals', 'requested_by', 'requested_by', 'users'),
    );
    await queryRunner.query(
      FK('fine_schedule_proposals', 'assembly', 'assembly_id', 'assemblies'),
    );

    // Versiones confirmadas de la tabla.
    await queryRunner.query(
      `CREATE TABLE "fine_schedules" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "assembly_id" uuid, "version" integer NOT NULL, "rules" jsonb NOT NULL, "source_fingerprints" jsonb NOT NULL, "proposal_id" uuid, "justification" text, "confirmed_by" uuid NOT NULL, "confirmed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_36eb7d35e462a4eaf9a80402889" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_04623bce98b0d55772709f0d0b" ON "fine_schedules" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_schedules_tenant_version" ON "fine_schedules" ("tenant_id", "version") WHERE "assembly_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_schedules_assembly_version" ON "fine_schedules" ("tenant_id", "assembly_id", "version") WHERE "assembly_id" IS NOT NULL`,
    );
    await queryRunner.query(
      FK('fine_schedules', 'tenant', 'tenant_id', 'tenants'),
    );
    await queryRunner.query(
      FK('fine_schedules', 'confirmed_by', 'confirmed_by', 'users'),
    );
    await queryRunner.query(
      FK('fine_schedules', 'assembly', 'assembly_id', 'assemblies'),
    );
    await queryRunner.query(
      FK(
        'fine_schedules',
        'proposal',
        'proposal_id',
        'fine_schedule_proposals',
      ),
    );

    // Clasificaciones PSC del agente.
    await queryRunner.query(
      `CREATE TABLE "fine_classifications" (${runColumns}, "sanction_process_id" uuid NOT NULL, "schedule_id" uuid NOT NULL, "result" jsonb, CONSTRAINT "PK_8778fbe8f8c85c373bb582bf5b4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f7a3db9bf9bb527f23b0c51f1b" ON "fine_classifications" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fine_classifications_process" ON "fine_classifications" ("tenant_id", "sanction_process_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_classifications_running" ON "fine_classifications" ("tenant_id", "sanction_process_id") WHERE "status" = 'RUNNING'`,
    );
    await queryRunner.query(
      FK('fine_classifications', 'tenant', 'tenant_id', 'tenants'),
    );
    await queryRunner.query(
      FK('fine_classifications', 'requested_by', 'requested_by', 'users'),
    );
    await queryRunner.query(
      FK(
        'fine_classifications',
        'sanction_process',
        'sanction_process_id',
        'sanction_processes',
      ),
    );
    await queryRunner.query(
      FK('fine_classifications', 'schedule', 'schedule_id', 'fine_schedules'),
    );

    // Conducta confirmada por el Consejo.
    await queryRunner.query(
      `CREATE TABLE "fine_classification_confirmations" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "classification_id" uuid, "schedule_id" uuid NOT NULL, "conduct_key" character varying(60) NOT NULL, "modifier_keys" jsonb NOT NULL, "justification" text, "confirmed_by" uuid NOT NULL, "confirmed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_81bce87a82e004069f0342e9d66" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c2ac2edda1e1831533a8d1adcf" ON "fine_classification_confirmations" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_classification_confirmations_process" ON "fine_classification_confirmations" ("tenant_id", "sanction_process_id") `,
    );
    await queryRunner.query(
      FK('fine_classification_confirmations', 'tenant', 'tenant_id', 'tenants'),
    );
    await queryRunner.query(
      FK(
        'fine_classification_confirmations',
        'confirmed_by',
        'confirmed_by',
        'users',
      ),
    );
    await queryRunner.query(
      FK(
        'fine_classification_confirmations',
        'sanction_process',
        'sanction_process_id',
        'sanction_processes',
      ),
    );
    await queryRunner.query(
      FK(
        'fine_classification_confirmations',
        'classification',
        'classification_id',
        'fine_classifications',
      ),
    );
    await queryRunner.query(
      FK(
        'fine_classification_confirmations',
        'schedule',
        'schedule_id',
        'fine_schedules',
      ),
    );

    // Valor fijado en el proceso.
    await queryRunner.query(
      `CREATE TABLE "fine_assessments" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "schedule_id" uuid, "rule" jsonb NOT NULL, "breakdown" jsonb NOT NULL, "amount" numeric(14,0) NOT NULL, "equivalence" text NOT NULL, "basis" text NOT NULL, "conduct" text, "assessed_by" uuid, "assessed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cd9901919f33dfadc3ff353128a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ad8e3f238dbb9b11944f3fbeb0" ON "fine_assessments" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_fine_assessments_process" ON "fine_assessments" ("tenant_id", "sanction_process_id") `,
    );
    await queryRunner.query(
      FK('fine_assessments', 'tenant', 'tenant_id', 'tenants'),
    );
    await queryRunner.query(
      FK('fine_assessments', 'assessed_by', 'assessed_by', 'users'),
    );
    await queryRunner.query(
      FK(
        'fine_assessments',
        'sanction_process',
        'sanction_process_id',
        'sanction_processes',
      ),
    );
    await queryRunner.query(
      FK('fine_assessments', 'schedule', 'schedule_id', 'fine_schedules'),
    );

    // Inmutabilidad.
    await queryRunner.query(`
      CREATE FUNCTION fine_agent_runs_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las ejecuciones del agente tasador no se eliminan';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
          OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'La identificación de una ejecución del agente tasador no se modifica';
        END IF;
        IF OLD.status <> 'RUNNING' THEN
          RAISE EXCEPTION 'Una ejecución terminada del agente tasador no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(`
      CREATE FUNCTION fine_records_guard() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'Las tablas de tasación, las clasificaciones confirmadas y las multas tasadas no se modifican ni se eliminan';
      END;
      $$ LANGUAGE plpgsql`);
    for (const table of ['fine_schedule_proposals', 'fine_classifications']) {
      await queryRunner.query(
        `CREATE TRIGGER ${table}_guard BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION fine_agent_runs_guard()`,
      );
    }
    for (const table of [
      'fine_schedules',
      'fine_classification_confirmations',
      'fine_assessments',
    ]) {
      await queryRunner.query(
        `CREATE TRIGGER ${table}_guard BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION fine_records_guard()`,
      );
    }

    // Capacidades.
    const values = FINE_CAPABILITY_SEED.map(
      ([key, domain, name, description]) =>
        `(${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
    ).join(', ');
    await queryRunner.query(
      `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES ${values}`,
    );
    await queryRunner.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT 'ADMINISTRADOR', "id" FROM "capabilities" WHERE "key" IN (${FINE_CAPABILITY_SEED.map(([key]) => quote(key)).join(', ')})`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = FINE_CAPABILITY_SEED.map(([key]) => quote(key)).join(', ');
    // `capabilities_guard` impide borrar las de sistema: se suspende solo para revertir.
    await queryRunner.query(`ALTER TABLE "capabilities" DISABLE TRIGGER USER`);
    await queryRunner.query(
      `DELETE FROM "capabilities" WHERE "key" IN (${keys})`,
    );
    await queryRunner.query(`ALTER TABLE "capabilities" ENABLE TRIGGER USER`);

    for (const table of [
      'fine_assessments',
      'fine_classification_confirmations',
      'fine_classifications',
      'fine_schedules',
      'fine_schedule_proposals',
    ]) {
      await queryRunner.query(`DROP TRIGGER ${table}_guard ON "${table}"`);
    }
    await queryRunner.query(`DROP FUNCTION fine_records_guard()`);
    await queryRunner.query(`DROP FUNCTION fine_agent_runs_guard()`);
    await queryRunner.query(`DROP TABLE "fine_assessments"`);
    await queryRunner.query(`DROP TABLE "fine_classification_confirmations"`);
    await queryRunner.query(`DROP TABLE "fine_classifications"`);
    await queryRunner.query(`DROP TABLE "fine_schedules"`);
    await queryRunner.query(`DROP TABLE "fine_schedule_proposals"`);
    await queryRunner.query(`DROP TYPE "public"."fine_agent_run_status"`);
  }
}
