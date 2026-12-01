import { MigrationInterface, QueryRunner } from 'typeorm';

const DOCUMENT_TYPES_WITHOUT_PROXY = `'CONVOCATION', 'ATTENDANCE', 'MINUTES', 'AUDIT_REPORT', 'RECORDING', 'ANNEX', 'PROXIES_MERGED'`;
const DOCUMENT_TYPES_WITH_PROXY = `'CONVOCATION', 'ATTENDANCE', 'PROXY', 'MINUTES', 'AUDIT_REPORT', 'RECORDING', 'ANNEX', 'PROXIES_MERGED'`;

/**
 * Los poderes dejan de ser un tipo de documento y pasan a `assembly_proxies`:
 * uno por inmueble (torre y apartamento) y asamblea, de solo lectura una vez
 * verificado. Al cerrar ya no se reemplazan: el PDF unificado se agrega aparte,
 * así que `assembly_documents` tampoco vuelve a permitir borrar lo verificado.
 *
 * Un poder cargado con el modelo anterior no tiene inmueble: si existe alguno
 * en un expediente abierto, la migración se detiene para revisarlo a mano.
 */
export class AssemblyProxies1796500000000 implements MigrationInterface {
  name = 'AssemblyProxies1796500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "assembly_documents" WHERE "type" = 'PROXY' AND "upload_status" = 'UPLOADED'`,
    )) as { count: number }[];
    if (count > 0) {
      throw new Error(
        `Hay ${count} poder(es) cargados como documento sin torre ni apartamento. Ciérralos o retíralos antes de migrar.`,
      );
    }
    await queryRunner.query(
      `DELETE FROM "assembly_documents" WHERE "type" = 'PROXY'`,
    );
    await this.replaceDocumentTypes(queryRunner, DOCUMENT_TYPES_WITHOUT_PROXY);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION assembly_documents_guard() RETURNS trigger AS $$
      DECLARE
        target_assembly uuid;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          target_assembly := OLD.assembly_id;
        ELSE
          target_assembly := NEW.assembly_id;
        END IF;
        IF EXISTS (SELECT 1 FROM assemblies WHERE id = target_assembly AND status = 'CLOSED') THEN
          RAISE EXCEPTION 'El expediente de la asamblea está cerrado';
        END IF;
        IF TG_OP = 'DELETE' AND OLD.upload_status = 'UPLOADED' THEN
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
      `CREATE TABLE "assembly_proxies" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "assembly_id" uuid NOT NULL, "storage_key" text NOT NULL, "file_name" character varying(255) NOT NULL, "content_type" character varying(255) NOT NULL, "size_bytes" bigint NOT NULL, "upload_status" "public"."assembly_upload_status" NOT NULL DEFAULT 'PENDING', "uploaded_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "property_id" uuid NOT NULL, CONSTRAINT "PK_7042aedd662c1b9c68519000e40" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ffab75edde7f555175e32835bb" ON "assembly_proxies" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_assembly_proxies_assembly" ON "assembly_proxies" ("assembly_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_assembly_proxies_property" ON "assembly_proxies" ("assembly_id", "property_id") WHERE "upload_status" = 'UPLOADED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_proxies" ADD CONSTRAINT "FK_assembly_proxies_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_proxies" ADD CONSTRAINT "FK_assembly_proxies_assembly" FOREIGN KEY ("assembly_id") REFERENCES "assemblies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_proxies" ADD CONSTRAINT "FK_assembly_proxies_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_proxies" ADD CONSTRAINT "FK_assembly_proxies_uploaded_by" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`
      CREATE FUNCTION assembly_proxies_guard() RETURNS trigger AS $$
      DECLARE
        target_assembly uuid;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          target_assembly := OLD.assembly_id;
        ELSE
          target_assembly := NEW.assembly_id;
        END IF;
        IF EXISTS (SELECT 1 FROM assemblies WHERE id = target_assembly AND status = 'CLOSED') THEN
          RAISE EXCEPTION 'El expediente de la asamblea está cerrado';
        END IF;
        IF TG_OP = 'DELETE' AND OLD.upload_status = 'UPLOADED' THEN
          RAISE EXCEPTION 'Un poder registrado no se puede eliminar';
        END IF;
        IF TG_OP = 'UPDATE' AND OLD.upload_status = 'UPLOADED' THEN
          RAISE EXCEPTION 'Un poder registrado no se puede modificar';
        END IF;
        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER assembly_proxies_guard BEFORE INSERT OR UPDATE OR DELETE ON "assembly_proxies" FOR EACH ROW EXECUTE FUNCTION assembly_proxies_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER assembly_proxies_guard ON "assembly_proxies"`,
    );
    await queryRunner.query(`DROP FUNCTION assembly_proxies_guard()`);
    await queryRunner.query(`DROP TABLE "assembly_proxies"`);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION assembly_documents_guard() RETURNS trigger AS $$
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
    await this.replaceDocumentTypes(queryRunner, DOCUMENT_TYPES_WITH_PROXY);
  }

  /** PostgreSQL no quita valores de un enum: se recrea y se convierte la columna. */
  private async replaceDocumentTypes(
    queryRunner: QueryRunner,
    values: string,
  ): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."assembly_document_type" RENAME TO "assembly_document_type_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."assembly_document_type" AS ENUM(${values})`,
    );
    await queryRunner.query(
      `ALTER TABLE "assembly_documents" ALTER COLUMN "type" TYPE "public"."assembly_document_type" USING "type"::"text"::"public"."assembly_document_type"`,
    );
    await queryRunner.query(`DROP TYPE "public"."assembly_document_type_old"`);
  }
}
