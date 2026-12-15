import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Parqueaderos privados de las unidades. Cada conjunto define cuántos admite
 * por unidad (`tenants.parkings_per_unit`, 0 a 10) y el SUPERADMIN los
 * registra, con su número y coeficiente opcional, en la carga de la estructura.
 */
export class PropertyParkings1799300000000 implements MigrationInterface {
  name = 'PropertyParkings1799300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "parkings_per_unit" smallint NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD CONSTRAINT "CHK_tenants_parkings_per_unit" CHECK ("parkings_per_unit" BETWEEN 0 AND 10)`,
    );
    await queryRunner.query(
      `CREATE TABLE "property_parkings" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenant_id" uuid NOT NULL, "property_id" uuid NOT NULL, "position" smallint NOT NULL, "number" character varying(20) NOT NULL, "coefficient" numeric(9,6), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_property_parkings" PRIMARY KEY ("id"), CONSTRAINT "CHK_property_parkings_position" CHECK ("position" BETWEEN 1 AND 10), CONSTRAINT "CHK_property_parkings_coefficient" CHECK ("coefficient" IS NULL OR "coefficient" > 0))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_property_parkings_tenant_id" ON "property_parkings" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_property_parkings_property_position" ON "property_parkings" ("property_id", "position")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_property_parkings_property_number" ON "property_parkings" ("property_id", "number")`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_parkings" ADD CONSTRAINT "FK_property_parkings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_parkings" ADD CONSTRAINT "FK_property_parkings_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "property_parkings"`);
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP CONSTRAINT "CHK_tenants_parkings_per_unit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "parkings_per_unit"`,
    );
  }
}
