import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlatformDocuments1796400000000 implements MigrationInterface {
  name = 'PlatformDocuments1796400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "platform_documents" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying(150) NOT NULL, "storage_key" text NOT NULL, "file_name" character varying(255) NOT NULL, "content_type" character varying(255) NOT NULL, "size_bytes" integer NOT NULL, "uploaded_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_8c867f51034f7d3f7c6ce2f0b67" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "platform_documents" ADD CONSTRAINT "FK_50d63476b15026fa58a5b3a41dd" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "platform_documents" DROP CONSTRAINT "FK_50d63476b15026fa58a5b3a41dd"`,
    );
    await queryRunner.query(`DROP TABLE "platform_documents"`);
  }
}
