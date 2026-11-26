import { MigrationInterface, QueryRunner } from 'typeorm';

export class TenantDocuments1796200000000 implements MigrationInterface {
  name = 'TenantDocuments1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tenant_documents" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying(150) NOT NULL, "storage_key" text NOT NULL, "file_name" character varying(255) NOT NULL, "content_type" character varying(255) NOT NULL, "size_bytes" integer NOT NULL, "uploaded_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9790c9cdb14cfc71b69a5dd5506" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d28f9c1d50c15d3640188d4d35" ON "tenant_documents" ("tenant_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_documents" ADD CONSTRAINT "FK_d28f9c1d50c15d3640188d4d35b" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_documents" ADD CONSTRAINT "FK_e38eb49b067acd7a248ddfa2579" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenant_documents" DROP CONSTRAINT "FK_e38eb49b067acd7a248ddfa2579"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_documents" DROP CONSTRAINT "FK_d28f9c1d50c15d3640188d4d35b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d28f9c1d50c15d3640188d4d35"`,
    );
    await queryRunner.query(`DROP TABLE "tenant_documents"`);
  }
}
