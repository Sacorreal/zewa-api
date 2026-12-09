import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El mes para impugnar ante el juez corre desde la notificación de la respuesta del Consejo a la
 * reposición (o desde la notificación de la resolución si no la hay), así que
 * el Consejo ya no responde contra el vencimiento judicial y el margen
 * [DIAS MARGEN ANTES DEL VENCIMIENTO JUDICIAL] deja de existir. Los `terms`
 * copiados en expedientes anteriores conservan la clave, que ya no se lee.
 */
export class JudicialTermFromCouncilResponse1797800000000 implements MigrationInterface {
  name = 'JudicialTermFromCouncilResponse1797800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" DROP COLUMN "judicial_margin_days"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" ADD "judicial_margin_days" smallint NOT NULL DEFAULT 5`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" ALTER COLUMN "judicial_margin_days" DROP DEFAULT`,
    );
  }
}
