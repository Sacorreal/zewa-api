import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Analista de descargos: ejecuciones del agente, ediciones del comentario y
 * decisión del Consejo sobre los descargos de un proceso sancionatorio.
 *
 * - `UQ_defense_analyses_running`: un solo análisis en curso por proceso.
 * - `defense_analyses_guard`: no se borran, su identificación no cambia y,
 *   al terminar (`COMPLETED | FAILED`), son inmutables: el concepto original
 *   se conserva.
 * - `defense_records_guard`: revisiones y decisiones solo se insertan.
 */
export class DefenseAnalyses1797000000000 implements MigrationInterface {
  name = 'DefenseAnalyses1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."defense_analysis_status" AS ENUM('RUNNING', 'COMPLETED', 'FAILED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."defense_outcome" AS ENUM('RECOMMEND_SANCTION', 'NOT_RECOMMEND_SANCTION', 'INCONCLUSIVE')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."defense_decision_type" AS ENUM('IMPOSE', 'NOT_IMPOSE')`,
    );

    await queryRunner.query(
      `CREATE TABLE "defense_analyses" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "status" "public"."defense_analysis_status" NOT NULL DEFAULT 'RUNNING', "outcome" "public"."defense_outcome", "analysis" text, "original_comment" text, "findings" jsonb, "sources" jsonb, "provider" character varying(32), "model" character varying(100), "input_tokens" integer, "output_tokens" integer, "failure_reason" text, "requested_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "completed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_a3c7ed0ca28bd4f7be268619c18" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2018ecbd93b68153874314cbdf" ON "defense_analyses" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_defense_analyses_process" ON "defense_analyses" ("tenant_id", "sanction_process_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_defense_analyses_running" ON "defense_analyses" ("tenant_id", "sanction_process_id") WHERE "status" = 'RUNNING'`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analyses" ADD CONSTRAINT "FK_defense_analyses_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analyses" ADD CONSTRAINT "FK_defense_analyses_sanction_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analyses" ADD CONSTRAINT "FK_defense_analyses_requested_by" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "defense_analysis_revisions" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "analysis_id" uuid NOT NULL, "comment" text NOT NULL, "edited_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_277899fb1a709e33dc2f881e09d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9b193bd7d0a530e3510725c206" ON "defense_analysis_revisions" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_defense_analysis_revisions_analysis" ON "defense_analysis_revisions" ("analysis_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analysis_revisions" ADD CONSTRAINT "FK_defense_analysis_revisions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analysis_revisions" ADD CONSTRAINT "FK_defense_analysis_revisions_analysis" FOREIGN KEY ("analysis_id") REFERENCES "defense_analyses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analysis_revisions" ADD CONSTRAINT "FK_defense_analysis_revisions_edited_by" FOREIGN KEY ("edited_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "defense_decisions" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "analysis_id" uuid NOT NULL, "decision" "public"."defense_decision_type" NOT NULL, "notes" text, "final_comment" text NOT NULL, "decided_by" uuid NOT NULL, "decided_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_defense_decisions_sanction_process" UNIQUE ("tenant_id", "sanction_process_id"), CONSTRAINT "PK_bd4d1bce93f0889402f58571f6d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ccdf524578a7adc0a337b0938c" ON "defense_decisions" ("tenant_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "FK_defense_decisions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "FK_defense_decisions_sanction_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "FK_defense_decisions_analysis" FOREIGN KEY ("analysis_id") REFERENCES "defense_analyses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "FK_defense_decisions_decided_by" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`
      CREATE FUNCTION defense_analyses_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los análisis de descargos no se eliminan';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.sanction_process_id IS DISTINCT FROM OLD.sanction_process_id
          OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
          OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'La identificación de un análisis de descargos no se modifica';
        END IF;
        IF OLD.status <> 'RUNNING' THEN
          RAISE EXCEPTION 'Un análisis de descargos terminado no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER defense_analyses_guard BEFORE UPDATE OR DELETE ON "defense_analyses" FOR EACH ROW EXECUTE FUNCTION defense_analyses_guard()`,
    );

    await queryRunner.query(`
      CREATE FUNCTION defense_records_guard() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'Las ediciones y decisiones sobre descargos no se modifican ni se eliminan';
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER defense_analysis_revisions_guard BEFORE UPDATE OR DELETE ON "defense_analysis_revisions" FOR EACH ROW EXECUTE FUNCTION defense_records_guard()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER defense_decisions_guard BEFORE UPDATE OR DELETE ON "defense_decisions" FOR EACH ROW EXECUTE FUNCTION defense_records_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER defense_decisions_guard ON "defense_decisions"`,
    );
    await queryRunner.query(
      `DROP TRIGGER defense_analysis_revisions_guard ON "defense_analysis_revisions"`,
    );
    await queryRunner.query(`DROP FUNCTION defense_records_guard()`);
    await queryRunner.query(
      `DROP TRIGGER defense_analyses_guard ON "defense_analyses"`,
    );
    await queryRunner.query(`DROP FUNCTION defense_analyses_guard()`);
    await queryRunner.query(`DROP TABLE "defense_decisions"`);
    await queryRunner.query(`DROP TABLE "defense_analysis_revisions"`);
    await queryRunner.query(`DROP TABLE "defense_analyses"`);
    await queryRunner.query(`DROP TYPE "public"."defense_decision_type"`);
    await queryRunner.query(`DROP TYPE "public"."defense_outcome"`);
    await queryRunner.query(`DROP TYPE "public"."defense_analysis_status"`);
  }
}
