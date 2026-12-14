import type { QueryRunner } from 'typeorm';

/** Literal SQL entre comillas simples. */
export const sqlLiteral = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** Agrega valores a un tipo enum (cada uno en su propia sentencia). */
export async function addEnumValues(
  queryRunner: QueryRunner,
  type: string,
  values: readonly string[],
): Promise<void> {
  for (const value of values) {
    await queryRunner.query(
      `ALTER TYPE "public"."${type}" ADD VALUE ${sqlLiteral(value)}`,
    );
  }
}

/**
 * Reemplaza un tipo enum por otro con los valores dados (PostgreSQL no quita
 * valores): para el `down` de una migración que los agregó. Las filas con los
 * valores quitados deben haberse eliminado o convertido antes.
 */
export async function restoreEnum(
  queryRunner: QueryRunner,
  type: string,
  values: readonly string[],
  columns: readonly [table: string, column: string][],
): Promise<void> {
  await queryRunner.query(
    `CREATE TYPE "public"."${type}_old" AS ENUM(${values.map(sqlLiteral).join(', ')})`,
  );
  for (const [table, column] of columns) {
    await queryRunner.query(
      `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE "public"."${type}_old" USING "${column}"::"text"::"public"."${type}_old"`,
    );
  }
  await queryRunner.query(`DROP TYPE "public"."${type}"`);
  await queryRunner.query(
    `ALTER TYPE "public"."${type}_old" RENAME TO "${type}"`,
  );
}
