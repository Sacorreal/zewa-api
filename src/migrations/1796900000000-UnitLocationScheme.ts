import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cada conjunto nombra la ubicación de sus unidades (Torre/Apartamento,
 * Manzana/Casa, solo Casa...). La torre pasa a ser una agrupación genérica y
 * opcional (`section`); los conjuntos existentes conservan Torre/Apartamento.
 */
export class UnitLocationScheme1796900000000 implements MigrationInterface {
  name = 'UnitLocationScheme1796900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "unit_section_label" character varying(30)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "unit_label" character varying(30) NOT NULL DEFAULT 'Apartamento'`,
    );
    await queryRunner.query(
      `UPDATE "tenants" SET "unit_section_label" = 'Torre'`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT "UQ_properties_tenant_tower_unit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" RENAME COLUMN "tower" TO "section"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ALTER COLUMN "section" DROP NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_properties_tenant_section_unit" ON "properties" ("tenant_id", "section", "unit") WHERE "section" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_properties_tenant_unit" ON "properties" ("tenant_id", "unit") WHERE "section" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "properties" WHERE "section" IS NULL`,
    )) as { count: number }[];
    if (count > 0) {
      throw new Error(
        `Hay ${count} unidad(es) sin agrupación; no caben en el modelo de torre y apartamento.`,
      );
    }
    await queryRunner.query(`DROP INDEX "public"."UQ_properties_tenant_unit"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_properties_tenant_section_unit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ALTER COLUMN "section" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" RENAME COLUMN "section" TO "tower"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "UQ_properties_tenant_tower_unit" UNIQUE ("tenant_id", "tower", "unit")`,
    );
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "unit_label"`);
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "unit_section_label"`,
    );
  }
}
