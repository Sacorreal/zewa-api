import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sesiones del Consejo, parte 6 (REGISTRO-SESIONES-CONSEJO, P6):
 * - `council_session_signers`: firmantes del acta con su rol en la sesión,
 *   su respuesta y la evidencia de la firma electrónica. Un solo Presidente
 *   y un solo Secretario por sesión.
 * - `council_session_signers_guard`: los firmantes no se borran, su
 *   identificación no cambia, una respuesta es definitiva (solo admite
 *   `membership_id → NULL`) y solo se agregan con el acta cargada y aún sin
 *   enviar a firma.
 * - `council_sessions_guard`: las sesiones no se borran; las cerradas y las
 *   canceladas son inmutables; el número del acta no cambia una vez asignado
 *   y el acta no cambia desde que se envía a firma.
 */
export class CouncilMinutesSignatures1799100000000 implements MigrationInterface {
  name = 'CouncilMinutesSignatures1799100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."council_session_signer_role" AS ENUM('PRESIDENTE', 'SECRETARIO', 'CONSEJERO')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."council_session_signer_answer" AS ENUM('PENDING', 'SIGNED', 'NOT_SIGNED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "council_session_signers" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "session_id" uuid NOT NULL, "council_member_id" uuid NOT NULL, "membership_id" uuid, "member_name" character varying(201) NOT NULL, "member_email" character varying(254) NOT NULL, "session_role" "public"."council_session_signer_role" NOT NULL, "answer" "public"."council_session_signer_answer" NOT NULL DEFAULT 'PENDING', "comment" character varying(1000), "answered_at" TIMESTAMP WITH TIME ZONE, "ip_address" character varying(64), "user_agent" character varying(512), "minutes_sha256" character varying(64), "signature_image_key" character varying(512), "answered_by_user_id" uuid, "token_hash" character varying(64), "token_expires_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_council_session_signers_answer" CHECK (("answer" = 'PENDING' AND "answered_at" IS NULL AND "minutes_sha256" IS NULL AND "signature_image_key" IS NULL AND "answered_by_user_id" IS NULL) OR ("answer" = 'SIGNED' AND "answered_at" IS NOT NULL AND "minutes_sha256" IS NOT NULL) OR ("answer" = 'NOT_SIGNED' AND "answered_at" IS NOT NULL AND "minutes_sha256" IS NOT NULL AND "comment" IS NOT NULL AND "signature_image_key" IS NULL)), CONSTRAINT "PK_0fef11b3613229f775ebc5178c3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_28bfb5063e5868db22579966f8" ON "council_session_signers" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_session_signers_member" ON "council_session_signers" ("session_id", "council_member_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_session_signers_token_hash" ON "council_session_signers" ("token_hash") WHERE "token_hash" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_session_signers_single_role" ON "council_session_signers" ("session_id", "session_role") WHERE "session_role" IN ('PRESIDENTE', 'SECRETARIO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_signers" ADD CONSTRAINT "FK_council_session_signers_session" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_signers" ADD CONSTRAINT "FK_council_session_signers_council_member" FOREIGN KEY ("council_member_id") REFERENCES "council_members"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_signers" ADD CONSTRAINT "FK_council_session_signers_membership" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_signers" ADD CONSTRAINT "FK_council_session_signers_answered_by" FOREIGN KEY ("answered_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`
      CREATE FUNCTION council_session_signers_guard() RETURNS trigger AS $$
      DECLARE
        session_status "public"."council_session_status";
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los firmantes del acta no se eliminan';
        END IF;
        IF TG_OP = 'INSERT' THEN
          SELECT status INTO session_status FROM council_sessions WHERE id = NEW.session_id;
          IF session_status IS DISTINCT FROM 'MINUTES_LOADED' THEN
            RAISE EXCEPTION 'Solo se agregan firmantes a un acta cargada que aún no se envía a firma';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.session_id IS DISTINCT FROM OLD.session_id
          OR NEW.council_member_id IS DISTINCT FROM OLD.council_member_id
          OR NEW.member_name IS DISTINCT FROM OLD.member_name
          OR NEW.member_email IS DISTINCT FROM OLD.member_email
          OR NEW.session_role IS DISTINCT FROM OLD.session_role
          OR NEW.created_at IS DISTINCT FROM OLD.created_at
          OR (NEW.membership_id IS DISTINCT FROM OLD.membership_id
              AND NEW.membership_id IS NOT NULL) THEN
          RAISE EXCEPTION 'La identificación de un firmante del acta no se modifica';
        END IF;
        IF OLD.answer <> 'PENDING' AND (
          NEW.answer IS DISTINCT FROM OLD.answer
          OR NEW.comment IS DISTINCT FROM OLD.comment
          OR NEW.answered_at IS DISTINCT FROM OLD.answered_at
          OR NEW.ip_address IS DISTINCT FROM OLD.ip_address
          OR NEW.user_agent IS DISTINCT FROM OLD.user_agent
          OR NEW.minutes_sha256 IS DISTINCT FROM OLD.minutes_sha256
          OR NEW.signature_image_key IS DISTINCT FROM OLD.signature_image_key
          OR NEW.answered_by_user_id IS DISTINCT FROM OLD.answered_by_user_id
          OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
          OR NEW.token_expires_at IS DISTINCT FROM OLD.token_expires_at) THEN
          RAISE EXCEPTION 'La respuesta de un firmante del acta no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `CREATE TRIGGER council_session_signers_guard BEFORE INSERT OR UPDATE OR DELETE ON "council_session_signers" FOR EACH ROW EXECUTE FUNCTION council_session_signers_guard()`,
    );

    await queryRunner.query(`
      CREATE FUNCTION council_sessions_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las sesiones del consejo no se eliminan';
        END IF;
        IF OLD.status IN ('CLOSED', 'CANCELLED') THEN
          RAISE EXCEPTION 'Una sesión del consejo cerrada o cancelada no se modifica';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.created_at IS DISTINCT FROM OLD.created_at
          OR (OLD.minutes_code IS NOT NULL AND (
            NEW.minutes_code IS DISTINCT FROM OLD.minutes_code
            OR NEW.minutes_year IS DISTINCT FROM OLD.minutes_year
            OR NEW.minutes_number IS DISTINCT FROM OLD.minutes_number)) THEN
          RAISE EXCEPTION 'La identificación de la sesión y el número de su acta no se modifican';
        END IF;
        IF OLD.status = 'COLLECTING_SIGNATURES' AND (
          NEW.minutes_key IS DISTINCT FROM OLD.minutes_key
          OR NEW.minutes_file_name IS DISTINCT FROM OLD.minutes_file_name
          OR NEW.minutes_size_bytes IS DISTINCT FROM OLD.minutes_size_bytes
          OR NEW.minutes_sha256 IS DISTINCT FROM OLD.minutes_sha256
          OR NEW.minutes_uploaded_at IS DISTINCT FROM OLD.minutes_uploaded_at
          OR NEW.minutes_uploaded_by_id IS DISTINCT FROM OLD.minutes_uploaded_by_id
          OR NEW.held_at IS DISTINCT FROM OLD.held_at
          OR NEW.kind IS DISTINCT FROM OLD.kind
          OR NEW.status NOT IN ('COLLECTING_SIGNATURES', 'CLOSED')) THEN
          RAISE EXCEPTION 'El acta enviada a firma no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `CREATE TRIGGER council_sessions_guard BEFORE UPDATE OR DELETE ON "council_sessions" FOR EACH ROW EXECUTE FUNCTION council_sessions_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER council_sessions_guard ON "council_sessions"`,
    );
    await queryRunner.query(`DROP FUNCTION council_sessions_guard()`);
    await queryRunner.query(
      `DROP TRIGGER council_session_signers_guard ON "council_session_signers"`,
    );
    await queryRunner.query(`DROP FUNCTION council_session_signers_guard()`);
    await queryRunner.query(`DROP TABLE "council_session_signers"`);
    await queryRunner.query(
      `DROP TYPE "public"."council_session_signer_answer"`,
    );
    await queryRunner.query(`DROP TYPE "public"."council_session_signer_role"`);
  }
}
