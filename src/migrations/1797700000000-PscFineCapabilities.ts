import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Capacidades del flujo PSC sobre el tasador de multas (FLUJO PSC, apartado 8):
 * - Pedir la clasificación (`fines.classification.manage`) es del
 *   administrador y del Consejo; confirmarla y fijar el valor de la multa
 *   son solo del Consejo.
 * - Programar y registrar la conciliación previa es del comité de convivencia.
 */
export const PSC_CAPABILITY_SEED = [
  [
    'fines.classification.confirm',
    'sanctions',
    'Confirmar la clasificación de un hecho de convivencia',
    'Confirmar, cambiar o clasificar a mano la conducta, los agravantes y los atenuantes de un proceso PSC, o descartarlo.',
  ],
  [
    'fines.assessment.confirm',
    'sanctions',
    'Fijar el valor de la multa y enviar la citación',
    'Revisar la vista previa de la citación y la tasación de un proceso PSC, y confirmarla.',
  ],
  [
    'sanctions.conciliation.record',
    'sanctions',
    'Registrar la conciliación previa',
    'Programar la audiencia de conciliación del comité de convivencia y registrar su resultado.',
  ],
] as const;

/** Decidir por el Consejo y conciliar por el comité no son del administrador. */
export const PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES: readonly string[] =
  PSC_CAPABILITY_SEED.map(([key]) => key);

export const PSC_ROLE_GRANTS: Record<string, readonly string[]> = {
  CONSEJO_ADMINISTRACION: [
    'fines.classification.manage',
    'fines.classification.confirm',
    'fines.assessment.confirm',
  ],
  COMITE_CONVIVENCIA: ['sanctions.conciliation.record'],
};

const CLASSIFICATION_MANAGE_DESCRIPTION = {
  previous:
    'Pedir la clasificación del agente y confirmar la conducta, los agravantes y los atenuantes de un proceso PSC.',
  current:
    'Pedir al agente la clasificación de un hecho de convivencia y consultar su propuesta y el monto sugerido.',
};

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const keyList = (keys: readonly string[]) => keys.map(quote).join(', ');

export class PscFineCapabilities1797700000000 implements MigrationInterface {
  name = 'PscFineCapabilities1797700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const values = PSC_CAPABILITY_SEED.map(
      ([key, domain, name, description]) =>
        `(${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
    ).join(', ');
    await queryRunner.query(
      `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES ${values}`,
    );
    for (const [role, keys] of Object.entries(PSC_ROLE_GRANTS)) {
      await queryRunner.query(
        `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT ${quote(role)}, "id" FROM "capabilities" WHERE "key" IN (${keyList(keys)}) ON CONFLICT DO NOTHING`,
      );
    }
    await this.describeClassificationManage(
      queryRunner,
      CLASSIFICATION_MANAGE_DESCRIPTION.current,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.describeClassificationManage(
      queryRunner,
      CLASSIFICATION_MANAGE_DESCRIPTION.previous,
    );
    await queryRunner.query(
      `DELETE FROM "role_capabilities" WHERE "role_code" = 'CONSEJO_ADMINISTRACION' AND "capability_id" IN (SELECT "id" FROM "capabilities" WHERE "key" = 'fines.classification.manage')`,
    );
    // `capabilities_guard` impide borrar las de sistema: se suspende solo para revertir.
    await queryRunner.query(`ALTER TABLE "capabilities" DISABLE TRIGGER USER`);
    await queryRunner.query(
      `DELETE FROM "capabilities" WHERE "key" IN (${keyList(PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES)})`,
    );
    await queryRunner.query(`ALTER TABLE "capabilities" ENABLE TRIGGER USER`);
  }

  private describeClassificationManage(
    queryRunner: QueryRunner,
    description: string,
  ): Promise<unknown> {
    return queryRunner.query(
      `UPDATE "capabilities" SET "description" = ${quote(description)} WHERE "key" = 'fines.classification.manage'`,
    );
  }
}
