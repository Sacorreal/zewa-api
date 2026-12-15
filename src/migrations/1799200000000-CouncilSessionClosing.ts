import { MigrationInterface, QueryRunner } from 'typeorm';

const SIGNED_MINUTES_COLUMNS = [
  'signed_minutes_key',
  'signed_minutes_file_name',
  'signed_minutes_size_bytes',
  'signed_minutes_sha256',
  'closed_at',
] as const;

/** Guard de P6 (`1799100000000-CouncilMinutesSignatures`), para el `down`. */
const P6_SESSIONS_GUARD = `
  CREATE OR REPLACE FUNCTION council_sessions_guard() RETURNS trigger AS $$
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
`;

/**
 * Sesiones del Consejo, parte 7 (REGISTRO-SESIONES-CONSEJO, P7):
 * - `council_sessions`: acta firmada (acta + hoja de firmas en un solo PDF)
 *   y fecha de cierre; `CHK_council_sessions_closed` exige que una sesión
 *   cerrada las tenga y que ninguna otra las tenga.
 * - `council_sessions_guard`: además de lo de P6, solo se cierra una sesión
 *   que recoge firmas y cuyos firmantes ya respondieron todos.
 * - `council_session_invitees_guard`: los convocados no se borran, su
 *   identificación no cambia, solo se agregan a una sesión convocada y su
 *   respuesta y su enlace solo cambian mientras la sesión sigue convocada
 *   (anular el enlace se admite siempre: lo hacen la carga del acta y la
 *   cancelación).
 */
export class CouncilSessionClosing1799200000000 implements MigrationInterface {
  name = 'CouncilSessionClosing1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD "signed_minutes_key" character varying(512), ADD "signed_minutes_file_name" character varying(255), ADD "signed_minutes_size_bytes" bigint, ADD "signed_minutes_sha256" character varying(64), ADD "closed_at" TIMESTAMP WITH TIME ZONE`,
    );
    const present = SIGNED_MINUTES_COLUMNS.map(
      (column) => `"${column}" IS NOT NULL`,
    ).join(' AND ');
    const absent = SIGNED_MINUTES_COLUMNS.map(
      (column) => `"${column}" IS NULL`,
    ).join(' AND ');
    await queryRunner.query(
      `ALTER TABLE "council_sessions" ADD CONSTRAINT "CHK_council_sessions_closed" CHECK (("status" = 'CLOSED' AND ${present}) OR ("status" <> 'CLOSED' AND ${absent}))`,
    );

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION council_sessions_guard() RETURNS trigger AS $$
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
        IF NEW.status = 'CLOSED' AND (
          OLD.status <> 'COLLECTING_SIGNATURES'
          OR EXISTS (
            SELECT 1 FROM council_session_signers
            WHERE session_id = NEW.id AND answer = 'PENDING')) THEN
          RAISE EXCEPTION 'Solo se cierra una sesión cuyos firmantes respondieron todos';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE FUNCTION council_session_invitees_guard() RETURNS trigger AS $$
      DECLARE
        session_status "public"."council_session_status";
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Los convocados de una sesión no se eliminan';
        END IF;
        SELECT status INTO session_status FROM council_sessions WHERE id = NEW.session_id;
        IF TG_OP = 'INSERT' THEN
          IF session_status IS DISTINCT FROM 'CONVENED' THEN
            RAISE EXCEPTION 'Solo se convoca a una sesión convocada';
          END IF;
          RETURN NEW;
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.session_id IS DISTINCT FROM OLD.session_id
          OR NEW.council_member_id IS DISTINCT FROM OLD.council_member_id
          OR NEW.member_name IS DISTINCT FROM OLD.member_name
          OR NEW.member_email IS DISTINCT FROM OLD.member_email
          OR NEW.created_at IS DISTINCT FROM OLD.created_at
          OR (NEW.membership_id IS DISTINCT FROM OLD.membership_id
              AND NEW.membership_id IS NOT NULL) THEN
          RAISE EXCEPTION 'La identificación de un convocado no se modifica';
        END IF;
        IF session_status IS DISTINCT FROM 'CONVENED' AND (
          NEW.response IS DISTINCT FROM OLD.response
          OR NEW.comment IS DISTINCT FROM OLD.comment
          OR NEW.responded_at IS DISTINCT FROM OLD.responded_at
          OR (NEW.token_hash IS DISTINCT FROM OLD.token_hash AND NEW.token_hash IS NOT NULL)
          OR (NEW.token_expires_at IS DISTINCT FROM OLD.token_expires_at AND NEW.token_expires_at IS NOT NULL)) THEN
          RAISE EXCEPTION 'La respuesta a la convocatoria ya no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `CREATE TRIGGER council_session_invitees_guard BEFORE INSERT OR UPDATE OR DELETE ON "council_session_invitees" FOR EACH ROW EXECUTE FUNCTION council_session_invitees_guard()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER council_session_invitees_guard ON "council_session_invitees"`,
    );
    await queryRunner.query(`DROP FUNCTION council_session_invitees_guard()`);
    await queryRunner.query(P6_SESSIONS_GUARD);
    await queryRunner.query(
      `ALTER TABLE "council_sessions" DROP CONSTRAINT "CHK_council_sessions_closed"`,
    );
    for (const column of [...SIGNED_MINUTES_COLUMNS].reverse()) {
      await queryRunner.query(
        `ALTER TABLE "council_sessions" DROP COLUMN "${column}"`,
      );
    }
  }
}
