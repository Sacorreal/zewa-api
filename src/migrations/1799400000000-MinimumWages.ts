import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Salario mínimo mensual legal vigente (SMMLV) por año, del contexto global
 * de ZEWA: base de las reglas de tasación expresadas en salarios mínimos.
 */
export class MinimumWages1799400000000 implements MigrationInterface {
  name = 'MinimumWages1799400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "minimum_wages" ("year" smallint NOT NULL, "amount" numeric(14,0) NOT NULL, "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_minimum_wages" PRIMARY KEY ("year"), CONSTRAINT "CHK_minimum_wages_year" CHECK ("year" BETWEEN 2000 AND 2100), CONSTRAINT "CHK_minimum_wages_amount" CHECK ("amount" > 0))`,
    );
    await queryRunner.query(
      `ALTER TABLE "minimum_wages" ADD CONSTRAINT "FK_minimum_wages_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "minimum_wages"`);
  }
}
