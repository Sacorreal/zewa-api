import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flujo PSC, firmeza y cierre (FLUJO PSC, paso 5.7):
 * - Estados `MEASURE_IN_PROGRESS` (MEDIDA EN APLICACIÓN) y `MEASURE_FULFILLED`
 *   (cierre por cumplimiento de la medida, terminal).
 * - Documento `CLOSURE_MEASURE_FULFILLED` (AUTO DE CIERRE CUMPLIMIENTO MEDIDA).
 * - Fechas de la medida con duración en el expediente, con quién las
 *   registró; `sanction_case_files_guard` las vuelve inmutables una vez fijadas.
 * - Capacidad `sanctions.measures.manage`, solo del administrador.
 */
export const MEASURE_CAPABILITY_SEED = [
  [
    'sanctions.measures.manage',
    'sanctions',
    'Registrar la aplicación de medidas',
    'Registrar las fechas de inicio y de fin de una sanción no pecuniaria con duración en firme.',
  ],
] as const;

const PREVIOUS_STATUSES = [
  'OPEN',
  'CLOSED',
  'PENDING_NOTIFICATION',
  'AWAITING_DEFENSE',
  'DEFENSE_REVIEW',
  'AWAITING_RESOLUTION',
  'RESOLUTION_NOTIFICATION',
  'APPEAL_WINDOW',
  'APPEAL_REVIEW',
  'JUDICIAL_WINDOW',
  'JUDICIAL_INQUIRY',
  'JUDICIAL_SUSPENDED',
  'FIRM',
  'CHARGE_ORDERED',
  'CHARGED',
  'PENDING_PAYMENT',
  'PAID',
  'REVOKED',
  'EXPIRED_TERMS',
  'REGISTERED',
  'VOIDED',
  'CLASSIFIED',
];

const PREVIOUS_DOCUMENT_KINDS = [
  'SUMMONS',
  'SANCTION_RESOLUTION_WITH_DEFENSE',
  'SANCTION_RESOLUTION_WITHOUT_DEFENSE',
  'NO_SANCTION_RESOLUTION',
  'APPEAL_DISMISSED',
  'APPEAL_GRANTED',
  'CLOSURE_EXPIRED_TERMS',
  'CLOSURE_REVOKED',
  'CLOSURE_PAID',
  'ACCOUNTING_ORDER',
  'PSC_OPENING_ORDER',
];

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** Reemplaza un tipo enum por otro con los valores dados (no se pueden quitar valores en PostgreSQL). */
async function restoreEnum(
  queryRunner: QueryRunner,
  type: string,
  values: readonly string[],
  columns: readonly [table: string, column: string][],
): Promise<void> {
  await queryRunner.query(
    `CREATE TYPE "public"."${type}_old" AS ENUM(${values.map(quote).join(', ')})`,
  );
  for (const [table, column] of columns) {
    await queryRunner.query(
      `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE "public"."${type}_old" USING "${column}"::"text"::"public"."${type}_old"`,
    );
  }
  await queryRunner.query(`DROP TYPE "public"."${type}"`);
  await queryRunner.query(
    `ALTER TYPE "public"."${type}_old" RENAME TO "${type}"`,
  );
}

const guardFunction = (measureLocked: boolean) => `
    CREATE OR REPLACE FUNCTION sanction_case_files_guard() RETURNS trigger AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'El expediente sancionatorio no se elimina';
      END IF;
      IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
        OR NEW.sanction_process_id IS DISTINCT FROM OLD.sanction_process_id
        OR NEW.reason IS DISTINCT FROM OLD.reason
        OR NEW.owner_names IS DISTINCT FROM OLD.owner_names
        OR NEW.owners IS DISTINCT FROM OLD.owners
        OR NEW.unit_location IS DISTINCT FROM OLD.unit_location
        OR NEW.assembly_id IS DISTINCT FROM OLD.assembly_id
        OR NEW.assembly_date IS DISTINCT FROM OLD.assembly_date
        OR NEW.respondents IS DISTINCT FROM OLD.respondents
        OR NEW.respondent_capacity IS DISTINCT FROM OLD.respondent_capacity
        OR NEW.terms IS DISTINCT FROM OLD.terms THEN
        RAISE EXCEPTION 'Los datos fijados al abrir el expediente no cambian';
      END IF;${
        measureLocked
          ? `
      IF OLD.measure_starts_on IS NOT NULL AND (
        NEW.measure_starts_on IS DISTINCT FROM OLD.measure_starts_on
        OR NEW.measure_ends_on IS DISTINCT FROM OLD.measure_ends_on
        OR NEW.measure_recorded_by IS DISTINCT FROM OLD.measure_recorded_by) THEN
        RAISE EXCEPTION 'Las fechas de la medida ya registradas no cambian';
      END IF;`
          : ''
      }
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql`;

export class SanctionFirmness1798400000000 implements MigrationInterface {
  name = 'SanctionFirmness1798400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const status of ['MEASURE_IN_PROGRESS', 'MEASURE_FULFILLED']) {
      await queryRunner.query(
        `ALTER TYPE "public"."sanction_process_status" ADD VALUE '${status}'`,
      );
    }
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_document_kind" ADD VALUE 'CLOSURE_MEASURE_FULFILLED'`,
    );

    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD "measure_starts_on" date`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD "measure_ends_on" date`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD "measure_recorded_by" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD CONSTRAINT "FK_sanction_case_files_measure_recorder" FOREIGN KEY ("measure_recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD CONSTRAINT "CHK_sanction_case_files_measure_dates" CHECK (("measure_starts_on" IS NULL AND "measure_ends_on" IS NULL AND "measure_recorded_by" IS NULL) OR ("measure_starts_on" IS NOT NULL AND "measure_ends_on" IS NOT NULL AND "measure_recorded_by" IS NOT NULL AND "measure_ends_on" >= "measure_starts_on"))`,
    );
    await queryRunner.query(guardFunction(true));

    const [[key, domain, name, description]] = MEASURE_CAPABILITY_SEED;
    await queryRunner.query(
      `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES (${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
    );
    await queryRunner.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT 'ADMINISTRADOR', "id" FROM "capabilities" WHERE "key" = ${quote(key)} ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = MEASURE_CAPABILITY_SEED.map(([key]) => quote(key));
    // `capabilities_guard` impide borrar las de sistema: se suspende solo para revertir.
    await queryRunner.query(`ALTER TABLE "capabilities" DISABLE TRIGGER USER`);
    await queryRunner.query(
      `DELETE FROM "capabilities" WHERE "key" IN (${keys.join(', ')})`,
    );
    await queryRunner.query(`ALTER TABLE "capabilities" ENABLE TRIGGER USER`);

    await queryRunner.query(guardFunction(false));
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP CONSTRAINT "CHK_sanction_case_files_measure_dates"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP CONSTRAINT "FK_sanction_case_files_measure_recorder"`,
    );
    for (const column of [
      'measure_recorded_by',
      'measure_ends_on',
      'measure_starts_on',
    ]) {
      await queryRunner.query(
        `ALTER TABLE "sanction_case_files" DROP COLUMN "${column}"`,
      );
    }

    // Los autos de cierre por cumplimiento no existían antes: se quitan (y sus entregas).
    for (const table of ['sanction_notifications', 'sanction_documents']) {
      await queryRunner.query(`ALTER TABLE "${table}" DISABLE TRIGGER USER`);
    }
    await queryRunner.query(
      `DELETE FROM "sanction_notifications" WHERE "document_id" IN (SELECT "id" FROM "sanction_documents" WHERE "kind" = 'CLOSURE_MEASURE_FULFILLED')`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_documents" WHERE "kind" = 'CLOSURE_MEASURE_FULFILLED'`,
    );
    for (const table of ['sanction_notifications', 'sanction_documents']) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE TRIGGER USER`);
    }
    await restoreEnum(
      queryRunner,
      'sanction_document_kind',
      PREVIOUS_DOCUMENT_KINDS,
      [['sanction_documents', 'kind']],
    );

    // Los expedientes con medida vuelven a EN FIRME (sin su historial de medida).
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" DISABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_process_status_changes" WHERE "to_status"::text IN ('MEASURE_IN_PROGRESS', 'MEASURE_FULFILLED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" ENABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `UPDATE "sanction_processes" SET "status" = 'FIRM' WHERE "status"::text IN ('MEASURE_IN_PROGRESS', 'MEASURE_FULFILLED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await restoreEnum(
      queryRunner,
      'sanction_process_status',
      PREVIOUS_STATUSES,
      [
        ['sanction_processes', 'status'],
        ['sanction_process_status_changes', 'from_status'],
        ['sanction_process_status_changes', 'to_status'],
      ],
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" SET DEFAULT 'OPEN'`,
    );
  }
}
