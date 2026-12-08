import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Listado confirmado: inmutable (no se borra ni cambia; sus unidades tampoco,
 * salvo el enlace al proceso que se abre en la misma confirmación).
 */
const IPA_BATCHES_GUARD = `
CREATE OR REPLACE FUNCTION ipa_batches_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'CONFIRMED' THEN
      RAISE EXCEPTION 'Un listado IPA confirmado no se borra.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'CONFIRMED' THEN
    RAISE EXCEPTION 'Un listado IPA confirmado no se modifica.';
  END IF;
  IF NEW.assembly_id <> OLD.assembly_id OR NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'La asamblea de un listado IPA no cambia.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ipa_batches_guard
BEFORE UPDATE OR DELETE ON ipa_batches
FOR EACH ROW EXECUTE FUNCTION ipa_batches_guard();

CREATE OR REPLACE FUNCTION ipa_batch_items_guard() RETURNS trigger AS $$
DECLARE
  batch_status ipa_batch_status;
BEGIN
  SELECT status INTO batch_status FROM ipa_batches
   WHERE id = COALESCE(NEW.batch_id, OLD.batch_id);
  IF batch_status IS NULL OR batch_status = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'Las unidades de un listado IPA confirmado no se modifican.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ipa_batch_items_guard
BEFORE INSERT OR UPDATE OR DELETE ON ipa_batch_items
FOR EACH ROW EXECUTE FUNCTION ipa_batch_items_guard();
`;

export class IpaFlow1797600000000 implements MigrationInterface {
  name = 'IpaFlow1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."ipa_batch_status" AS ENUM('DRAFT', 'CONFIRMED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "ipa_batches" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "assembly_id" uuid NOT NULL, "status" "public"."ipa_batch_status" NOT NULL DEFAULT 'DRAFT', "created_by" uuid, "confirmed_by" uuid, "confirmed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_632753f744d94d88d0186e6713b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6b8f4b37349e4b6e4076c4d2dc" ON "ipa_batches"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "ipa_batch_items" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "batch_id" uuid NOT NULL, "property_id" uuid NOT NULL, "reason" character varying(2000) NOT NULL, "evidence_key" text, "evidence_file_name" character varying(255), "evidence_content_type" character varying(120), "evidence_size_bytes" bigint, "evidence_status" "public"."sanction_upload_status", "sanction_process_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_7bc7df2f48e2b3ce77c50314228" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6b1b537efbfeb10b9d3818a1a3" ON "ipa_batch_items"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ipa_batch_items_property" ON "ipa_batch_items"  ("batch_id", "property_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ipa_batches_draft" ON "ipa_batches" ("tenant_id", "assembly_id") WHERE "status" = 'DRAFT'`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batches" ADD CONSTRAINT "FK_6b8f4b37349e4b6e4076c4d2dc0" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batches" ADD CONSTRAINT "FK_9110ffc580c0d1f903a7ebb97ff" FOREIGN KEY ("assembly_id") REFERENCES "assemblies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batch_items" ADD CONSTRAINT "FK_68b5ddb6d59e6dff3f53224fcd3" FOREIGN KEY ("batch_id") REFERENCES "ipa_batches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batch_items" ADD CONSTRAINT "FK_94657c86217a6c321e3f9f028c1" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batch_items" ADD CONSTRAINT "FK_36d01c59ce7d1bc92e9a9dd29f2" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(IPA_BATCHES_GUARD);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS ipa_batch_items_guard ON ipa_batch_items`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS ipa_batches_guard ON ipa_batches`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS ipa_batch_items_guard()`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ipa_batches_guard()`);
    await queryRunner.query(`DROP INDEX "public"."UQ_ipa_batches_draft"`);
    await queryRunner.query(
      `ALTER TABLE "ipa_batch_items" DROP CONSTRAINT "FK_36d01c59ce7d1bc92e9a9dd29f2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batch_items" DROP CONSTRAINT "FK_94657c86217a6c321e3f9f028c1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batch_items" DROP CONSTRAINT "FK_68b5ddb6d59e6dff3f53224fcd3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batches" DROP CONSTRAINT "FK_9110ffc580c0d1f903a7ebb97ff"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_batches" DROP CONSTRAINT "FK_6b8f4b37349e4b6e4076c4d2dc0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_ipa_batch_items_property"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6b1b537efbfeb10b9d3818a1a3"`,
    );
    await queryRunner.query(`DROP TABLE "ipa_batch_items"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6b8f4b37349e4b6e4076c4d2dc"`,
    );
    await queryRunner.query(`DROP TABLE "ipa_batches"`);
    await queryRunner.query(`DROP TYPE "public"."ipa_batch_status"`);
  }
}
