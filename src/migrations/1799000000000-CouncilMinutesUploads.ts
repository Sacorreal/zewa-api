import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sesiones del Consejo, parte 5 (REGISTRO-SESIONES-CONSEJO, P5):
 * - `council_minutes_uploads`: subida del acta reservada y sin confirmar
 *   (una por sesión).
 * - `council_sessions`: quién cargó el acta vigente y cuándo.
 */
export class CouncilMinutesUploads1799000000000 implements MigrationInterface {
  name = 'CouncilMinutesUploads1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "council_minutes_uploads" ("tenant_id" uuid NOT NULL, "session_id" uuid NOT NULL, "storage_key" character varying(512) NOT NULL, "file_name" character varying(255) NOT NULL, "size_bytes" bigint NOT NULL, "reserved_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_016199420c6f5603ec58305f62f" PRIMARY KEY ("session_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ae1275e648ae59b9c7802abd27" ON "council_minutes_uploads" ("tenant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_minutes_uploads" ADD CONSTRAINT "FK_council_minutes_uploads_session" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_minutes_uploads" ADD CONSTRAINT "FK_council_minutes_uploads_reserved_by" FOREIGN KEY ("reserved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD "minutes_uploaded_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD "minutes_uploaded_by_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD CONSTRAINT "FK_council_sessions_minutes_uploaded_by" FOREIGN KEY ("minutes_uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "council_sessions" DROP CONSTRAINT "FK_council_sessions_minutes_uploaded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_sessions" DROP COLUMN "minutes_uploaded_by_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_sessions" DROP COLUMN "minutes_uploaded_at"`,
    );
    await queryRunner.query(`DROP TABLE "council_minutes_uploads"`);
  }
}
