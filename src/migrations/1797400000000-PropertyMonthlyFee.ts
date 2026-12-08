import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Expensa común mensual de cada inmueble, en pesos enteros. La
 * registra el administrador con la carga masiva de inmuebles y es la base de
 * las multas que se expresan en expensas (Ley 675, art. 59).
 */
export class PropertyMonthlyFee1797400000000 implements MigrationInterface {
  name = 'PropertyMonthlyFee1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD "monthly_fee" numeric(14,0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "CHK_properties_monthly_fee_positive" CHECK ("monthly_fee" IS NULL OR "monthly_fee" > 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT "CHK_properties_monthly_fee_positive"`,
    );
    await queryRunner.query(
      `ALTER TABLE "properties" DROP COLUMN "monthly_fee"`,
    );
  }
}
