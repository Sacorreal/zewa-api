import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Procesos sancionatorios (PSC, IPA) y su consecutivo por conjunto, tipo y año.
 *
 * - `tenants.code`: sigla del conjunto (NDP), única cuando existe; los
 *   conjuntos anteriores quedan sin sigla hasta que el SUPERADMIN la registre.
 * - `sanction_process_sequences`: contador y configuración del número inicial.
 * - `sanction_processes_guard`: un proceso no se elimina y su identificación
 *   (tipo, año, consecutivo, código e inmueble) no cambia nunca.
 */
export class SanctionProcesses1796700000000 implements MigrationInterface {
  name = 'SanctionProcesses1796700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "code" character varying(10)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_tenants_code" ON "tenants" ("code") WHERE "code" IS NOT NULL`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."sanction_process_type" AS ENUM('PSC', 'IPA')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_process_status" AS ENUM('OPEN', 'CLOSED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_processes" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "type" "public"."sanction_process_type" NOT NULL, "year" integer NOT NULL, "number" integer NOT NULL, "code" character varying(80) NOT NULL, "property_id" uuid NOT NULL, "status" "public"."sanction_process_status" NOT NULL DEFAULT 'OPEN', "created_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_sanction_processes_number" UNIQUE ("tenant_id", "type", "year", "number"), CONSTRAINT "UQ_sanction_processes_code" UNIQUE ("tenant_id", "code"), CONSTRAINT "PK_c518179076ce27b0196e9cfb18e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_998604a451c0b0e5e2c036794f" ON "sanction_processes" ("tenant_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ADD CONSTRAINT "FK_sanction_processes_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ADD CONSTRAINT "FK_sanction_processes_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ADD CONSTRAINT "FK_sanction_processes_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "sanction_process_sequences" ("tenant_id" uuid NOT NULL, "type" "public"."sanction_process_type" NOT NULL, "year" integer NOT NULL, "last_number" integer NOT NULL, CONSTRAINT "PK_7d3538ee250aa31ef14e158b688" PRIMARY KEY ("tenant_id", "type", "year"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_sequences" ADD CONSTRAINT "FK_sanction_process_sequences_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`
      CREATE FUNCTION sanction_processes_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los procesos sancionatorios no se eliminan';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.type IS DISTINCT FROM OLD.type
          OR NEW.year IS DISTINCT FROM OLD.year
          OR NEW.number IS DISTINCT FROM OLD.number
          OR NEW.code IS DISTINCT FROM OLD.code
          OR NEW.property_id IS DISTINCT FROM OLD.property_id THEN
          RAISE EXCEPTION 'La identificación de un proceso sancionatorio no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER sanction_processes_guard BEFORE UPDATE OR DELETE ON "sanction_processes" FOR EACH ROW EXECUTE FUNCTION sanction_processes_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER sanction_processes_guard ON "sanction_processes"`,
    );
    await queryRunner.query(`DROP FUNCTION sanction_processes_guard()`);
    await queryRunner.query(
      `ALTER TABLE "sanction_process_sequences" DROP CONSTRAINT "FK_sanction_process_sequences_tenant"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_process_sequences"`);
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" DROP CONSTRAINT "FK_sanction_processes_created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" DROP CONSTRAINT "FK_sanction_processes_property"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" DROP CONSTRAINT "FK_sanction_processes_tenant"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_998604a451c0b0e5e2c036794f"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_processes"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_process_status"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_process_type"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_tenants_code"`);
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "code"`);
  }
}
