import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flujo PSC, motor compartido de destinatarios (bloque B5):
 * - Responsables del proceso fijados en el expediente (`respondents` y
 *   `respondent_capacity`): arrendatarios o propietarios. Los expedientes
 *   existentes (IPA) quedan con los propietarios como responsables.
 * - Roles de destinatario `LESSEE` (principal) y `OWNER_COPY` / `PROXY_COPY`
 *   (copia informativa, que no cuenta como notificación del acto).
 * - `sanction_case_files_guard` protege también los responsables.
 */

const PREVIOUS_RECIPIENT_ROLES = [
  'OWNER',
  'PROXY',
  'COUNCIL',
  'ADMINISTRATOR',
  'ACCOUNTANT',
];

const quote = (value: string) => `'${value}'`;

const guardFunction = (extraColumns: readonly string[]) => `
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
        ${extraColumns.map((column) => `OR NEW.${column} IS DISTINCT FROM OLD.${column}`).join('\n        ')}
        OR NEW.terms IS DISTINCT FROM OLD.terms THEN
        RAISE EXCEPTION 'Los datos fijados al abrir el expediente no cambian';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql`;

export class CaseRespondents1798100000000 implements MigrationInterface {
  name = 'CaseRespondents1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."case_respondent_capacity" AS ENUM('OWNER', 'LESSEE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD "respondent_capacity" "public"."case_respondent_capacity" NOT NULL DEFAULT 'OWNER'`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD "respondents" jsonb`,
    );
    // El guard aún no conoce la columna: rellenarla no toca lo protegido.
    await queryRunner.query(
      `UPDATE "sanction_case_files" SET "respondents" = "owners"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ALTER COLUMN "respondents" SET NOT NULL`,
    );
    await queryRunner.query(
      guardFunction(['respondents', 'respondent_capacity']),
    );

    for (const role of ['LESSEE', 'OWNER_COPY', 'PROXY_COPY']) {
      await queryRunner.query(
        `ALTER TYPE "public"."sanction_recipient_role" ADD VALUE '${role}'`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las notificaciones son de solo inserción: sus roles nuevos se reasignan
    // al rol equivalente anterior para poder revertir el tipo.
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" DISABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `UPDATE "sanction_notifications" SET "recipient_role" = CASE "recipient_role"::text WHEN 'PROXY_COPY' THEN 'PROXY'::"public"."sanction_recipient_role" ELSE 'OWNER'::"public"."sanction_recipient_role" END WHERE "recipient_role"::text IN ('LESSEE', 'OWNER_COPY', 'PROXY_COPY')`,
    );
    const roles = PREVIOUS_RECIPIENT_ROLES.map(quote).join(', ');
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_recipient_role_old" AS ENUM(${roles})`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" ALTER COLUMN "recipient_role" TYPE "public"."sanction_recipient_role_old" USING "recipient_role"::"text"::"public"."sanction_recipient_role_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."sanction_recipient_role"`);
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_recipient_role_old" RENAME TO "sanction_recipient_role"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" ENABLE TRIGGER USER`,
    );

    await queryRunner.query(guardFunction([]));
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP COLUMN "respondents"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP COLUMN "respondent_capacity"`,
    );
    await queryRunner.query(`DROP TYPE "public"."case_respondent_capacity"`);
  }
}
