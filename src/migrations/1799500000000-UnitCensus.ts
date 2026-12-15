import { MigrationInterface, QueryRunner } from 'typeorm';
import { addEnumValues, restoreEnum } from './support/enum-migrations';

const PREVIOUS_RELATIONS = ['OWNER', 'LESSEE'] as const;

/**
 * Censo completo de la unidad (formato del conjunto): teléfonos y fecha de
 * nacimiento de cada persona, residentes del hogar (relación `RESIDENT`, con
 * fecha de llegada y parentesco), inmobiliaria del inmueble, y vehículos y
 * mascotas de la unidad (cero o más de cada uno).
 *
 * Los CHECK comparan el enum como texto: un valor recién agregado no puede
 * usarse como enum en la misma transacción.
 */
export class UnitCensus1799500000000 implements MigrationInterface {
  name = 'UnitCensus1799500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "memberships" ADD "landline_phone" character varying(30), ADD "alternate_phone" character varying(30), ADD "birth_date" date`,
    );

    await addEnumValues(queryRunner, 'property_relation', ['RESIDENT']);
    await queryRunner.query(
      `CREATE TYPE "public"."household_kinship" AS ENUM('SPOUSE', 'CHILD', 'PARENT', 'SIBLING', 'GRANDCHILD', 'OTHER_RELATIVE', 'NON_RELATIVE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" ADD "arrival_on" date, ADD "kinship" "public"."household_kinship"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" ADD CONSTRAINT "CHK_property_occupants_arrival_on" CHECK ("arrival_on" IS NULL OR "relation"::text IN ('LESSEE', 'RESIDENT'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" ADD CONSTRAINT "CHK_property_occupants_kinship" CHECK ("kinship" IS NULL OR "relation"::text = 'RESIDENT')`,
    );

    await queryRunner.query(
      `ALTER TABLE "properties" ADD "managed_by_agency" boolean NOT NULL DEFAULT false, ADD "agency_name" character varying(120)`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "CHK_properties_agency_name" CHECK ("agency_name" IS NULL OR "managed_by_agency")`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."vehicle_kind" AS ENUM('CAR', 'MOTORCYCLE', 'PICKUP_VAN', 'BICYCLE', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TABLE "property_vehicles" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenant_id" uuid NOT NULL, "property_id" uuid NOT NULL, "kind" "public"."vehicle_kind" NOT NULL, "brand" character varying(50), "model" character varying(50), "color" character varying(30), "plate" character varying(10), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_property_vehicles" PRIMARY KEY ("id"), CONSTRAINT "CHK_property_vehicles_plate" CHECK ("plate" IS NULL OR "plate" ~ '^[A-Z0-9]{4,10}$'), CONSTRAINT "CHK_property_vehicles_plate_required" CHECK ("plate" IS NOT NULL OR "kind" IN ('BICYCLE', 'OTHER')))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_property_vehicles_tenant_plate" ON "property_vehicles" ("tenant_id", "plate") WHERE "plate" IS NOT NULL`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."pet_kind" AS ENUM('DOG', 'CAT', 'BIRD', 'FISH', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TABLE "property_pets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenant_id" uuid NOT NULL, "property_id" uuid NOT NULL, "kind" "public"."pet_kind" NOT NULL, "breed" character varying(60), "name" character varying(60), "quantity" smallint NOT NULL DEFAULT 1, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_property_pets" PRIMARY KEY ("id"), CONSTRAINT "CHK_property_pets_quantity" CHECK ("quantity" BETWEEN 1 AND 50))`,
    );

    for (const table of ['property_vehicles', 'property_pets']) {
      await queryRunner.query(
        `CREATE INDEX "IDX_${table}_tenant_id" ON "${table}" ("tenant_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_${table}_property_id" ON "${table}" ("property_id")`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "property_pets"`);
    await queryRunner.query(`DROP TYPE "public"."pet_kind"`);
    await queryRunner.query(`DROP TABLE "property_vehicles"`);
    await queryRunner.query(`DROP TYPE "public"."vehicle_kind"`);

    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT "CHK_properties_agency_name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN "agency_name", DROP COLUMN "managed_by_agency"`,
    );

    await queryRunner.query(
      `ALTER TABLE "property_occupants" DROP CONSTRAINT "CHK_property_occupants_kinship"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" DROP CONSTRAINT "CHK_property_occupants_arrival_on"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_occupants" DROP COLUMN "kinship", DROP COLUMN "arrival_on"`,
    );
    await queryRunner.query(`DROP TYPE "public"."household_kinship"`);
    // Los residentes no existían antes: se retiran sus relaciones.
    await queryRunner.query(
      `DELETE FROM "property_occupants" WHERE "relation"::text = 'RESIDENT'`,
    );
    await restoreEnum(queryRunner, 'property_relation', PREVIOUS_RELATIONS, [
      ['property_occupants', 'relation'],
    ]);

    await queryRunner.query(
      `ALTER TABLE "memberships" DROP COLUMN "birth_date", DROP COLUMN "alternate_phone", DROP COLUMN "landline_phone"`,
    );
  }
}
