import { MigrationInterface, QueryRunner } from 'typeorm';

export class TenantDashboard1796100000000 implements MigrationInterface {
  name = 'TenantDashboard1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."property_occupancy" AS ENUM('OWNER_OCCUPIED', 'LEASED', 'VACANT')`,
    );
    await queryRunner.query(
      `CREATE TABLE "properties" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "tower" character varying(20) NOT NULL, "unit" character varying(20) NOT NULL, "coefficient" numeric(9,6) NOT NULL, "occupancy" "public"."property_occupancy", "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_properties_tenant_tower_unit" UNIQUE ("tenant_id", "tower", "unit"), CONSTRAINT "PK_2d83bfa0b9fcd45dee1785af44d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6bcd5c3d46689610c9bbf14e0e" ON "properties"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."property_relation" AS ENUM('OWNER', 'LESSEE')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."occupant_status" AS ENUM('PENDING', 'CONFIRMED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "property_occupants" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "property_id" uuid NOT NULL, "membership_id" uuid NOT NULL, "relation" "public"."property_relation" NOT NULL, "status" "public"."occupant_status" NOT NULL DEFAULT 'PENDING', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_property_occupants_property_membership_relation" UNIQUE ("property_id", "membership_id", "relation"), CONSTRAINT "PK_f816c66cad9859abe6f5173a0ee" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e3503d22cd0a0022f8ed298c4a" ON "property_occupants"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_95deb334d93c8a421b3d7a21d2" ON "property_occupants"  ("property_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d90fc431f1e437ac84e5961acd" ON "property_occupants"  ("membership_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "address" character varying(200)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "city" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "phone" character varying(30)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD "contact_email" character varying(254)`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ADD "first_name" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ADD "last_name" character varying(100)`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."document_type" AS ENUM('CC', 'CE', 'TI', 'PA', 'PPT', 'NIT')`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ADD "document_type" "public"."document_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ADD "document_number" character varying(30)`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ADD "phone" character varying(30)`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "FK_6bcd5c3d46689610c9bbf14e0eb" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" ADD CONSTRAINT "FK_95deb334d93c8a421b3d7a21d20" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" ADD CONSTRAINT "FK_d90fc431f1e437ac84e5961acd9" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "property_occupants" DROP CONSTRAINT "FK_d90fc431f1e437ac84e5961acd9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" DROP CONSTRAINT "FK_95deb334d93c8a421b3d7a21d20"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT "FK_6bcd5c3d46689610c9bbf14e0eb"`,
    );
    await queryRunner.query(`ALTER TABLE "memberships" DROP COLUMN "phone"`);
    await queryRunner.query(
      `ALTER TABLE "memberships" DROP COLUMN "document_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" DROP COLUMN "document_type"`,
    );
    await queryRunner.query(`DROP TYPE "public"."document_type"`);
    await queryRunner.query(
      `ALTER TABLE "memberships" DROP COLUMN "last_name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" DROP COLUMN "first_name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN "contact_email"`,
    );
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "phone"`);
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "city"`);
    await queryRunner.query(`ALTER TABLE "tenants" DROP COLUMN "address"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d90fc431f1e437ac84e5961acd"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_95deb334d93c8a421b3d7a21d2"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e3503d22cd0a0022f8ed298c4a"`,
    );
    await queryRunner.query(`DROP TABLE "property_occupants"`);
    await queryRunner.query(`DROP TYPE "public"."occupant_status"`);
    await queryRunner.query(`DROP TYPE "public"."property_relation"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6bcd5c3d46689610c9bbf14e0e"`,
    );
    await queryRunner.query(`DROP TABLE "properties"`);
    await queryRunner.query(`DROP TYPE "public"."property_occupancy"`);
  }
}
