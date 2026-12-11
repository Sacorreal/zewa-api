import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flujo PSC, fijación del valor y citación (bloque B6): la tasación fijada
 * puede ser una medida no pecuniaria (Ley 675 de 2001, art. 59), sin valor en
 * pesos. `fine_assessments` guarda la clase de sanción y la medida; el valor y
 * su equivalencia solo existen en la multa. Lo ya tasado queda como multa.
 */
export class NonPecuniaryAssessments1798200000000 implements MigrationInterface {
  name = 'NonPecuniaryAssessments1798200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."fine_assessment_kind" AS ENUM('PECUNIARY', 'NON_PECUNIARY')`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ADD "sanction_kind" "public"."fine_assessment_kind" NOT NULL DEFAULT 'PECUNIARY'`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ADD "measure" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ALTER COLUMN "amount" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ALTER COLUMN "equivalence" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ADD CONSTRAINT "CHK_fine_assessments_kind" CHECK (("sanction_kind" = 'PECUNIARY' AND "amount" IS NOT NULL AND "equivalence" IS NOT NULL AND "measure" IS NULL) OR ("sanction_kind" = 'NON_PECUNIARY' AND "amount" IS NULL AND "equivalence" IS NULL AND "measure" IS NOT NULL))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" DROP CONSTRAINT "CHK_fine_assessments_kind"`,
    );
    // `fine_records_guard` impide borrar: solo se revierte sin medidas fijadas.
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ALTER COLUMN "equivalence" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" ALTER COLUMN "amount" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" DROP COLUMN "measure"`,
    );
    await queryRunner.query(
      `ALTER TABLE "fine_assessments" DROP COLUMN "sanction_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."fine_assessment_kind"`);
  }
}
