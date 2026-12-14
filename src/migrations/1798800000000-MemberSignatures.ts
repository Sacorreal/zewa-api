import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sesiones del Consejo, parte 3 (REGISTRO-SESIONES-CONSEJO, P3): imagen PNG
 * opcional de la firma de cada persona del conjunto, que la hoja de firmas
 * de las actas copia al firmar.
 */
export class MemberSignatures1798800000000 implements MigrationInterface {
  name = 'MemberSignatures1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "member_signatures" ("membership_id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "image_key" character varying(512) NOT NULL, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_member_signatures" PRIMARY KEY ("membership_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_member_signatures_tenant" ON "member_signatures" ("tenant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "member_signatures" ADD CONSTRAINT "FK_member_signatures_membership" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "member_signatures" ADD CONSTRAINT "FK_member_signatures_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "member_signatures"`);
  }
}
