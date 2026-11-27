import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Asambleas generales y su expediente documental. Los triggers son la segunda
 * barrera de inmutabilidad (la primera es el servicio):
 * - `assemblies`: una asamblea cerrada no cambia; fecha y tipo solo en borrador.
 * - `assembly_documents`: nada cambia en un expediente cerrado, y un documento
 *   verificado (`UPLOADED`) no se borra salvo al cerrar (unificación de poderes),
 *   que lo habilita con `SET LOCAL zewa.assembly_closing = 'on'`.
 */
export class Assemblies1796300000000 implements MigrationInterface {
  name = 'Assemblies1796300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."assembly_type" AS ENUM('ORDINARY', 'EXTRAORDINARY')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."assembly_status" AS ENUM('DRAFT', 'IN_PROGRESS', 'CLOSED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "assemblies" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "number" integer NOT NULL, "type" "public"."assembly_type" NOT NULL, "held_on" date NOT NULL, "status" "public"."assembly_status" NOT NULL DEFAULT 'DRAFT', "created_by" uuid NOT NULL, "closed_at" TIMESTAMP WITH TIME ZONE, "closed_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_assemblies_tenant_number" UNIQUE ("tenant_id", "number"), CONSTRAINT "PK_25f742ba403068985d28f3fe0c7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c4083f9f6c8da24f505e02f0f3" ON "assemblies" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."assembly_document_type" AS ENUM('CONVOCATION', 'ATTENDANCE', 'PROXY', 'MINUTES', 'AUDIT_REPORT', 'RECORDING', 'ANNEX', 'PROXIES_MERGED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."assembly_upload_status" AS ENUM('PENDING', 'UPLOADED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "assembly_documents" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "assembly_id" uuid NOT NULL, "type" "public"."assembly_document_type" NOT NULL, "name" character varying(150) NOT NULL, "storage_key" text NOT NULL, "file_name" character varying(255) NOT NULL, "content_type" character varying(255) NOT NULL, "size_bytes" bigint NOT NULL, "upload_status" "public"."assembly_upload_status" NOT NULL DEFAULT 'PENDING', "uploaded_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1fe7218c5b51458066849e9e7bc" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_7a82b6ce3e029cc096a11d99f5" ON "assembly_documents" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_assembly_documents_assembly" ON "assembly_documents" ("assembly_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "assemblies" ADD CONSTRAINT "FK_assemblies_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assemblies" ADD CONSTRAINT "FK_assemblies_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assemblies" ADD CONSTRAINT "FK_assemblies_closed_by" FOREIGN KEY ("closed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" ADD CONSTRAINT "FK_assembly_documents_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" ADD CONSTRAINT "FK_assembly_documents_assembly" FOREIGN KEY ("assembly_id") REFERENCES "assemblies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" ADD CONSTRAINT "FK_assembly_documents_uploaded_by" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`
      CREATE FUNCTION assemblies_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las asambleas no se eliminan';
        END IF;
        IF OLD.status = 'CLOSED' THEN
          RAISE EXCEPTION 'El expediente de la asamblea está cerrado';
        END IF;
        IF OLD.status <> 'DRAFT'
           AND (NEW.type IS DISTINCT FROM OLD.type OR NEW.held_on IS DISTINCT FROM OLD.held_on) THEN
          RAISE EXCEPTION 'La fecha y el tipo solo se editan en borrador';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER assemblies_guard BEFORE UPDATE OR DELETE ON "assemblies" FOR EACH ROW EXECUTE FUNCTION assemblies_guard()`,
    );

    await queryRunner.query(`
      CREATE FUNCTION assembly_documents_guard() RETURNS trigger AS $$
      DECLARE
        target_assembly uuid;
        closing boolean := COALESCE(current_setting('zewa.assembly_closing', true), '') = 'on';
      BEGIN
        IF TG_OP = 'DELETE' THEN
          target_assembly := OLD.assembly_id;
        ELSE
          target_assembly := NEW.assembly_id;
        END IF;
        IF EXISTS (SELECT 1 FROM assemblies WHERE id = target_assembly AND status = 'CLOSED') THEN
          RAISE EXCEPTION 'El expediente de la asamblea está cerrado';
        END IF;
        IF TG_OP = 'DELETE' AND OLD.upload_status = 'UPLOADED' AND NOT closing THEN
          RAISE EXCEPTION 'Un documento del expediente no se puede eliminar';
        END IF;
        IF TG_OP = 'UPDATE' AND OLD.upload_status = 'UPLOADED' THEN
          RAISE EXCEPTION 'Un documento del expediente no se puede modificar';
        END IF;
        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER assembly_documents_guard BEFORE INSERT OR UPDATE OR DELETE ON "assembly_documents" FOR EACH ROW EXECUTE FUNCTION assembly_documents_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER assembly_documents_guard ON "assembly_documents"`,
    );
    await queryRunner.query(`DROP FUNCTION assembly_documents_guard()`);
    await queryRunner.query(`DROP TRIGGER assemblies_guard ON "assemblies"`);
    await queryRunner.query(`DROP FUNCTION assemblies_guard()`);
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" DROP CONSTRAINT "FK_assembly_documents_uploaded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" DROP CONSTRAINT "FK_assembly_documents_assembly"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" DROP CONSTRAINT "FK_assembly_documents_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assemblies" DROP CONSTRAINT "FK_assemblies_closed_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assemblies" DROP CONSTRAINT "FK_assemblies_created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assemblies" DROP CONSTRAINT "FK_assemblies_tenant"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_assembly_documents_assembly"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_7a82b6ce3e029cc096a11d99f5"`,
    );
    await queryRunner.query(`DROP TABLE "assembly_documents"`);
    await queryRunner.query(`DROP TYPE "public"."assembly_upload_status"`);
    await queryRunner.query(`DROP TYPE "public"."assembly_document_type"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c4083f9f6c8da24f505e02f0f3"`,
    );
    await queryRunner.query(`DROP TABLE "assemblies"`);
    await queryRunner.query(`DROP TYPE "public"."assembly_status"`);
    await queryRunner.query(`DROP TYPE "public"."assembly_type"`);
  }
}
