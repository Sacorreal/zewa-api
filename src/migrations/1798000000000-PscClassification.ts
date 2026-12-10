import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flujo PSC, clasificación y confirmación por el Consejo (FLUJO PSC, pasos
 * 5.2 y 5.3):
 * - Estado `CLASSIFIED` (CLASIFICADO).
 * - Documento `PSC_OPENING_ORDER` (AUTO DE APERTURA PSC).
 * - Decisión de conciliación guardada con la confirmación de la clasificación
 *   (`conciliation`): no cambia aunque después cambie la tabla (CA-24). La
 *   protege el `fine_records_guard` existente.
 */

/** Estados anteriores a esta migración, para revertir el tipo. */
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

export class PscClassification1798000000000 implements MigrationInterface {
  name = 'PscClassification1798000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'CLASSIFIED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_document_kind" ADD VALUE 'PSC_OPENING_ORDER'`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_classification_confirmations" ADD "conciliation" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fine_classification_confirmations" DROP COLUMN "conciliation"`,
    );

    // Los autos de apertura no existían antes: se quitan (sus entregas también).
    for (const table of ['sanction_notifications', 'sanction_documents']) {
      await queryRunner.query(`ALTER TABLE "${table}" DISABLE TRIGGER USER`);
    }
    await queryRunner.query(
      `DELETE FROM "sanction_notifications" WHERE "document_id" IN (SELECT "id" FROM "sanction_documents" WHERE "kind" = 'PSC_OPENING_ORDER')`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_documents" WHERE "kind" = 'PSC_OPENING_ORDER'`,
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

    // Los procesos clasificados vuelven a registro (sin su historial de clasificación).
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" DISABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_process_status_changes" WHERE "from_status" = 'CLASSIFIED' OR "to_status" = 'CLASSIFIED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" ENABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `UPDATE "sanction_processes" SET "status" = 'REGISTERED' WHERE "status" = 'CLASSIFIED'`,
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
