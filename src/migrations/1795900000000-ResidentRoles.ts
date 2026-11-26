import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Roles de residente y propietario. PostgreSQL no permite quitar valores de
 * un enum: el `down` recrea el tipo sin ellos (falla si alguna fila los usa).
 */
export class ResidentRoles1795900000000 implements MigrationInterface {
  name = 'ResidentRoles1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."membership_role_name" ADD VALUE IF NOT EXISTS 'RESIDENTE'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."membership_role_name" ADD VALUE IF NOT EXISTS 'PROPIETARIO'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."membership_role_name" RENAME TO "membership_role_name_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."membership_role_name" AS ENUM('ADMINISTRADOR')`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ALTER COLUMN "role" TYPE "public"."membership_role_name" USING "role"::"text"::"public"."membership_role_name"`,
    );
    await queryRunner.query(`DROP TYPE "public"."membership_role_name_old"`);
  }
}
