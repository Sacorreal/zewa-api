import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Consejo de administración: nombramientos de propietarios con aceptación
 * por correo.
 *
 * - Índices únicos parciales: una persona ocupa un solo cupo, y Presidente y
 *   Secretario tienen un cupo cada uno (contando pendientes y vigentes).
 * - `council_members_guard`: los nombramientos no se eliminan, su
 *   identificación no cambia y los respondidos o retirados son inmutables.
 *   La única excepción es `membership_id → NULL` cuando la persona sale del
 *   censo (`ON DELETE SET NULL`); el historial conserva nombre y correo.
 */
export class CouncilMembers1796800000000 implements MigrationInterface {
  name = 'CouncilMembers1796800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."council_role" AS ENUM('PRESIDENTE', 'SECRETARIO', 'MIEMBRO')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."council_member_status" AS ENUM('PENDING', 'ACTIVE', 'DECLINED', 'REMOVED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "council_members" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "property_id" uuid NOT NULL, "membership_id" uuid, "member_name" character varying(201) NOT NULL, "member_email" character varying(254) NOT NULL, "role" "public"."council_role" NOT NULL, "status" "public"."council_member_status" NOT NULL DEFAULT 'PENDING', "token_hash" character varying(64), "token_expires_at" TIMESTAMP WITH TIME ZONE, "responded_at" TIMESTAMP WITH TIME ZONE, "removed_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0e8d377df62ee2d6b264be4cf2d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3ad32e8cf8e8758351f252d5e0" ON "council_members" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_members_membership" ON "council_members" ("tenant_id", "membership_id") WHERE "status" IN ('PENDING', 'ACTIVE')`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_members_single_role" ON "council_members" ("tenant_id", "role") WHERE "role" IN ('PRESIDENTE', 'SECRETARIO') AND "status" IN ('PENDING', 'ACTIVE')`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_members_token_hash" ON "council_members" ("token_hash") WHERE "token_hash" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" ADD CONSTRAINT "FK_council_members_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" ADD CONSTRAINT "FK_council_members_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" ADD CONSTRAINT "FK_council_members_membership" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" ADD CONSTRAINT "FK_council_members_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`
      CREATE FUNCTION council_members_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los nombramientos del consejo no se eliminan';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.property_id IS DISTINCT FROM OLD.property_id
          OR NEW.member_name IS DISTINCT FROM OLD.member_name
          OR NEW.member_email IS DISTINCT FROM OLD.member_email
          OR NEW.created_by IS DISTINCT FROM OLD.created_by
          OR NEW.created_at IS DISTINCT FROM OLD.created_at
          OR (NEW.membership_id IS DISTINCT FROM OLD.membership_id
              AND NEW.membership_id IS NOT NULL) THEN
          RAISE EXCEPTION 'La identificación de un nombramiento del consejo no se modifica';
        END IF;
        IF OLD.status IN ('DECLINED', 'REMOVED') AND (
          NEW.status IS DISTINCT FROM OLD.status
          OR NEW.role IS DISTINCT FROM OLD.role
          OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
          OR NEW.token_expires_at IS DISTINCT FROM OLD.token_expires_at
          OR NEW.responded_at IS DISTINCT FROM OLD.responded_at
          OR NEW.removed_at IS DISTINCT FROM OLD.removed_at) THEN
          RAISE EXCEPTION 'Un nombramiento rechazado o retirado no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER council_members_guard BEFORE UPDATE OR DELETE ON "council_members" FOR EACH ROW EXECUTE FUNCTION council_members_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER council_members_guard ON "council_members"`,
    );
    await queryRunner.query(`DROP FUNCTION council_members_guard()`);
    await queryRunner.query(
      `ALTER TABLE "council_members" DROP CONSTRAINT "FK_council_members_created_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" DROP CONSTRAINT "FK_council_members_membership"`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" DROP CONSTRAINT "FK_council_members_property"`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_members" DROP CONSTRAINT "FK_council_members_tenant"`,
    );
    await queryRunner.query(`DROP TABLE "council_members"`);
    await queryRunner.query(`DROP TYPE "public"."council_member_status"`);
    await queryRunner.query(`DROP TYPE "public"."council_role"`);
  }
}
