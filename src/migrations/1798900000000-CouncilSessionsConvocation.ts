import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sesiones del Consejo, parte 4 (REGISTRO-SESIONES-CONSEJO, P4):
 * - `council_sessions`: la sesión, su tipo, su estado y las columnas del acta
 *   (número y archivo) que se llenan al cargarla.
 * - `council_session_convocations`: convocatoria (modalidad, lugar o URL,
 *   objeto y UID estable de la invitación de calendario).
 * - `council_session_invitees`: miembros convocados y su respuesta de asistencia.
 */
export class CouncilSessionsConvocation1798900000000 implements MigrationInterface {
  name = 'CouncilSessionsConvocation1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."council_session_kind" AS ENUM('ORDINARY', 'EXTRAORDINARY')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."council_session_status" AS ENUM('CONVENED', 'AWAITING_MINUTES', 'MINUTES_LOADED', 'COLLECTING_SIGNATURES', 'CLOSED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."council_session_modality" AS ENUM('IN_PERSON', 'VIRTUAL')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."council_session_invitation_response" AS ENUM('PENDING', 'ACCEPTED', 'DECLINED')`,
    );

    await queryRunner.query(
      `CREATE TABLE "council_sessions" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "held_at" TIMESTAMP WITH TIME ZONE NOT NULL, "kind" "public"."council_session_kind" NOT NULL, "convened" boolean NOT NULL, "status" "public"."council_session_status" NOT NULL, "minutes_year" integer, "minutes_number" integer, "minutes_code" character varying(30), "minutes_key" character varying(512), "minutes_file_name" character varying(255), "minutes_size_bytes" bigint, "minutes_sha256" character varying(64), "cancellation_reason" character varying(500), "cancelled_at" TIMESTAMP WITH TIME ZONE, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_b5e0a4b375f8df6790be056f341" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2b2347952a5c6d3799b800fb95" ON "council_sessions" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_sessions_minutes_code" ON "council_sessions" ("tenant_id", "minutes_code") WHERE "minutes_code" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD CONSTRAINT "FK_council_sessions_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD CONSTRAINT "FK_council_sessions_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "council_session_convocations" ("tenant_id" uuid NOT NULL, "session_id" uuid NOT NULL, "modality" "public"."council_session_modality" NOT NULL, "location" character varying(300), "meeting_url" character varying(2048), "purpose" character varying(2000) NOT NULL, "calendar_uid" character varying(255) NOT NULL, "sent_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "CHK_council_session_convocations_modality" CHECK (("modality" = 'IN_PERSON' AND "location" IS NOT NULL AND "meeting_url" IS NULL) OR ("modality" = 'VIRTUAL' AND "meeting_url" IS NOT NULL AND "location" IS NULL)), CONSTRAINT "PK_55235c2da998aec6ba1b4640b9c" PRIMARY KEY ("session_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8b896f85069412d4be6ed7482e" ON "council_session_convocations" ("tenant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_convocations" ADD CONSTRAINT "FK_council_session_convocations_session" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "council_session_invitees" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "session_id" uuid NOT NULL, "council_member_id" uuid NOT NULL, "membership_id" uuid, "member_name" character varying(201) NOT NULL, "member_email" character varying(254) NOT NULL, "response" "public"."council_session_invitation_response" NOT NULL DEFAULT 'PENDING', "responded_at" TIMESTAMP WITH TIME ZONE, "comment" character varying(1000), "token_hash" character varying(64), "token_expires_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a73e5e0c6ea3de539b610374e7f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6226a82315f1246b037aa79706" ON "council_session_invitees" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_session_invitees_member" ON "council_session_invitees" ("session_id", "council_member_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_council_session_invitees_token_hash" ON "council_session_invitees" ("token_hash") WHERE "token_hash" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_invitees" ADD CONSTRAINT "FK_council_session_invitees_session" FOREIGN KEY ("session_id") REFERENCES "council_sessions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_invitees" ADD CONSTRAINT "FK_council_session_invitees_council_member" FOREIGN KEY ("council_member_id") REFERENCES "council_members"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_session_invitees" ADD CONSTRAINT "FK_council_session_invitees_membership" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "council_session_invitees"`);
    await queryRunner.query(`DROP TABLE "council_session_convocations"`);
    await queryRunner.query(`DROP TABLE "council_sessions"`);
    await queryRunner.query(
      `DROP TYPE "public"."council_session_invitation_response"`,
    );
    await queryRunner.query(`DROP TYPE "public"."council_session_modality"`);
    await queryRunner.query(`DROP TYPE "public"."council_session_status"`);
    await queryRunner.query(`DROP TYPE "public"."council_session_kind"`);
  }
}
