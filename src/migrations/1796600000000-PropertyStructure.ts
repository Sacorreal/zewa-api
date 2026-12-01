import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Los inmuebles pasan a ser la estructura del conjunto (torre y apartamento),
 * que registra el SUPERADMIN por CSV sin coeficiente: el administrador lo
 * completa después, así que deja de ser obligatorio.
 */
export class PropertyStructure1796600000000 implements MigrationInterface {
  name = 'PropertyStructure1796600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ALTER COLUMN "coefficient" DROP NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "properties" WHERE "coefficient" IS NULL`,
    )) as { count: number }[];
    if (count > 0) {
      throw new Error(
        `Hay ${count} inmueble(s) sin coeficiente; complétalos antes de revertir.`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "properties" ALTER COLUMN "coefficient" SET NOT NULL`,
    );
  }
}
