import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sesiones del Consejo, parte 2 (REGISTRO-SESIONES-CONSEJO, P2): la
 * invitación de activación distingue a quién activa. `ADMINISTRATOR` (las
 * existentes) conserva el correo de marca ZEWA y el login por NIT; `MEMBER`
 * (consejeros) va a nombre del conjunto y vuelve al acceso de residentes.
 */
export class InvitationAudience1798700000000 implements MigrationInterface {
  name = 'InvitationAudience1798700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."invitation_audience" AS ENUM('ADMINISTRATOR', 'MEMBER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "invitations" ADD "audience" "public"."invitation_audience" NOT NULL DEFAULT 'ADMINISTRATOR'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "invitations" DROP COLUMN "audience"`);
    await queryRunner.query(`DROP TYPE "public"."invitation_audience"`);
  }
}
