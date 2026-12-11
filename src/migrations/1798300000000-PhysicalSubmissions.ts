import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flujo PSC, descargos y recursos (bloque B7), pieza compartida con IPA: los
 * descargos o el recurso radicados en físico los registra la administración
 * en nombre del investigado, con la fecha de radicación, el soporte escaneado
 * y quién los cargó. Los escritos anteriores quedan como enviados por el
 * formulario, con la fecha de su envío en Colombia.
 */
export class PhysicalSubmissions1798300000000 implements MigrationInterface {
  name = 'PhysicalSubmissions1798300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_submission_channel" AS ENUM('ONLINE', 'PHYSICAL')`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD "channel" "public"."sanction_submission_channel" NOT NULL DEFAULT 'ONLINE'`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD "filed_on" date`,
    );
    // `sanction_submissions_guard` impide actualizar: se suspende solo para el relleno.
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DISABLE TRIGGER sanction_submissions_guard`,
    );
    await queryRunner.query(
      `UPDATE "sanction_submissions" SET "filed_on" = ("submitted_at" AT TIME ZONE 'America/Bogota')::date`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ENABLE TRIGGER sanction_submissions_guard`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ALTER COLUMN "filed_on" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD "recorded_by" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD "support_attachment_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD CONSTRAINT "FK_sanction_submissions_recorded_by" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD CONSTRAINT "FK_sanction_submissions_support" FOREIGN KEY ("support_attachment_id") REFERENCES "sanction_attachments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD CONSTRAINT "CHK_sanction_submissions_channel" CHECK (("channel" = 'ONLINE' AND "recorded_by" IS NULL AND "support_attachment_id" IS NULL) OR ("channel" = 'PHYSICAL' AND "recorded_by" IS NOT NULL AND "support_attachment_id" IS NOT NULL))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP CONSTRAINT "CHK_sanction_submissions_channel"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP CONSTRAINT "FK_sanction_submissions_support"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP CONSTRAINT "FK_sanction_submissions_recorded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP COLUMN "support_attachment_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP COLUMN "recorded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP COLUMN "filed_on"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP COLUMN "channel"`,
    );
    await queryRunner.query(`DROP TYPE "public"."sanction_submission_channel"`);
  }
}
