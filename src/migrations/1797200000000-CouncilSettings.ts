import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Configuración del consejo de administración por conjunto: el correo
 * colectivo al que se notifica al consejo como órgano.
 */
export class CouncilSettings1797200000000 implements MigrationInterface {
  name = 'CouncilSettings1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "council_settings" ("tenant_id" uuid NOT NULL, "notification_email" character varying(254), "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_council_settings" PRIMARY KEY ("tenant_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_settings" ADD CONSTRAINT "FK_council_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_settings" ADD CONSTRAINT "FK_council_settings_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "council_settings"`);
  }
}
