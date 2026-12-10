import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Flujo PSC, registro del hecho (FLUJO PSC, paso 5.1 y apartado 3):
 * - Estados `REGISTERED` (REGISTRO) y `VOIDED` (ANULADO).
 * - Facultad sancionatoria del Consejo del conjunto (`council_authority_settings`).
 * - Hecho del proceso (`psc_incidents`) y tipo y descripción de sus pruebas
 *   (`psc_evidence`), editables solo en REGISTRO.
 * - Las pruebas confirmadas (`ADMIN_EVIDENCE`) se pueden quitar solo en
 *   REGISTRO; el resto de los archivos del expediente siguen inmutables.
 * - Capacidad `sanctions.psc.open`, solo del administrador.
 */
export const PSC_REGISTRATION_CAPABILITY_SEED = [
  [
    'sanctions.psc.open',
    'sanctions',
    'Abrir procesos PSC',
    'Registrar hechos de convivencia, editarlos mientras están en registro y anularlos con motivo.',
  ],
] as const;

const PSC_GUARDS = `
CREATE FUNCTION psc_process_registered(process_id uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM sanction_processes WHERE id = process_id AND status::text = 'REGISTERED'
  );
$$ LANGUAGE sql STABLE;

CREATE FUNCTION psc_incidents_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'El hecho de un proceso PSC no se borra';
  END IF;
  IF NEW.sanction_process_id IS DISTINCT FROM OLD.sanction_process_id
    OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.council_authority IS DISTINCT FROM OLD.council_authority
    OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Los datos fijados al abrir el proceso PSC no cambian';
  END IF;
  IF NOT psc_process_registered(OLD.sanction_process_id) THEN
    RAISE EXCEPTION 'El hecho solo se edita mientras el proceso está en registro';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER psc_incidents_guard
BEFORE UPDATE OR DELETE ON psc_incidents
FOR EACH ROW EXECUTE FUNCTION psc_incidents_guard();

CREATE FUNCTION psc_evidence_guard() RETURNS trigger AS $$
BEGIN
  IF NOT psc_process_registered(COALESCE(NEW.sanction_process_id, OLD.sanction_process_id)) THEN
    RAISE EXCEPTION 'Las pruebas solo cambian mientras el proceso está en registro';
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.attachment_id IS DISTINCT FROM OLD.attachment_id
    OR NEW.sanction_process_id IS DISTINCT FROM OLD.sanction_process_id
    OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id) THEN
    RAISE EXCEPTION 'Una prueba no cambia de archivo ni de proceso';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER psc_evidence_guard
BEFORE INSERT OR UPDATE OR DELETE ON psc_evidence
FOR EACH ROW EXECUTE FUNCTION psc_evidence_guard();
`;

/** Un archivo confirmado no cambia; solo se quita una prueba de un PSC en registro. */
const ATTACHMENTS_GUARD = `
CREATE OR REPLACE FUNCTION sanction_attachments_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.upload_status = 'UPLOADED' THEN
    IF TG_OP = 'DELETE'
      AND OLD.origin = 'ADMIN_EVIDENCE'
      AND psc_process_registered(OLD.sanction_process_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Un archivo confirmado del expediente no se modifica ni se elimina';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql`;

const PREVIOUS_ATTACHMENTS_GUARD = `
CREATE OR REPLACE FUNCTION sanction_attachments_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.upload_status = 'UPLOADED' THEN
    RAISE EXCEPTION 'Un archivo confirmado del expediente no se modifica ni se elimina';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql`;

/** Estados anteriores a esta migración, para revertir el tipo. */
const PREVIOUS_STATUSES = [
  'OPEN',
  'CLOSED',
  'PENDING_NOTIFICATION',
  'AWAITING_DEFENSE',
  'DEFENSE_REVIEW',
  'AWAITING_RESOLUTION',
  'RESOLUTION_NOTIFICATION',
  'APPEAL_WINDOW',
  'APPEAL_REVIEW',
  'JUDICIAL_WINDOW',
  'JUDICIAL_INQUIRY',
  'JUDICIAL_SUSPENDED',
  'FIRM',
  'CHARGE_ORDERED',
  'CHARGED',
  'PENDING_PAYMENT',
  'PAID',
  'REVOKED',
  'EXPIRED_TERMS',
];

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

export class PscRegistration1797900000000 implements MigrationInterface {
  name = 'PscRegistration1797900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'REGISTERED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'VOIDED'`,
    );

    await queryRunner.query(
      `CREATE TABLE "council_authority_settings" ("tenant_id" uuid NOT NULL, "document" character varying(200) NOT NULL, "article" character varying(40) NOT NULL, "numeral" character varying(40), "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_council_authority_settings" PRIMARY KEY ("tenant_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_authority_settings" ADD CONSTRAINT "FK_council_authority_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "council_authority_settings" ADD CONSTRAINT "FK_council_authority_settings_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."psc_incident_time_kind" AS ENUM('EXACT', 'RANGE', 'UNKNOWN')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."psc_report_source" AS ENUM('SECURITY', 'ADMINISTRATION', 'RESIDENT', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."psc_offender_capacity" AS ENUM('OWNER', 'LESSEE', 'RESIDENT', 'VISITOR', 'WORKER', 'UNIDENTIFIED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."psc_evidence_kind" AS ENUM('PHOTO', 'VIDEO_AUDIO', 'SECURITY_LOG', 'WRITTEN_COMPLAINT', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TABLE "psc_incidents" ("sanction_process_id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "occurred_on" date NOT NULL, "time_kind" "public"."psc_incident_time_kind" NOT NULL, "time_from" character varying(5), "time_to" character varying(5), "place" character varying(200) NOT NULL, "report_source" "public"."psc_report_source" NOT NULL, "report_source_other" character varying(120), "reporter_name" character varying(160), "reporter_property_id" uuid, "reporter_contact" character varying(160), "offender_capacity" "public"."psc_offender_capacity" NOT NULL, "description" text NOT NULL, "affected_party_membership_id" uuid, "affected_party_name" character varying(160), "affected_party_email" character varying(254), "previous_process_id" uuid, "council_authority" jsonb NOT NULL, "created_by" uuid NOT NULL, "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "REL_psc_incidents_process" UNIQUE ("sanction_process_id"), CONSTRAINT "PK_psc_incidents" PRIMARY KEY ("sanction_process_id"), CONSTRAINT "CHK_psc_incidents_time" CHECK (("time_kind" = 'EXACT' AND "time_from" IS NOT NULL AND "time_to" IS NULL) OR ("time_kind" = 'RANGE' AND "time_from" IS NOT NULL AND "time_to" IS NOT NULL) OR ("time_kind" = 'UNKNOWN' AND "time_from" IS NULL AND "time_to" IS NULL)), CONSTRAINT "CHK_psc_incidents_report_source" CHECK ("report_source" <> 'OTHER' OR "report_source_other" IS NOT NULL), CONSTRAINT "CHK_psc_incidents_affected_party" CHECK ("affected_party_membership_id" IS NULL OR "affected_party_name" IS NOT NULL))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_psc_incidents_tenant" ON "psc_incidents" ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "psc_evidence" ("attachment_id" uuid NOT NULL, "sanction_process_id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "kind" "public"."psc_evidence_kind" NOT NULL, "description" character varying(200) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "REL_psc_evidence_attachment" UNIQUE ("attachment_id"), CONSTRAINT "PK_psc_evidence" PRIMARY KEY ("attachment_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_psc_evidence_process" ON "psc_evidence" ("sanction_process_id") `,
    );
    for (const [table, constraint, column, target, onDelete] of [
      [
        'psc_incidents',
        'FK_psc_incidents_process',
        'sanction_process_id',
        'sanction_processes',
        'RESTRICT',
      ],
      [
        'psc_incidents',
        'FK_psc_incidents_tenant',
        'tenant_id',
        'tenants',
        'RESTRICT',
      ],
      [
        'psc_incidents',
        'FK_psc_incidents_reporter_property',
        'reporter_property_id',
        'properties',
        'RESTRICT',
      ],
      [
        'psc_incidents',
        'FK_psc_incidents_affected_party',
        'affected_party_membership_id',
        'memberships',
        'SET NULL',
      ],
      [
        'psc_incidents',
        'FK_psc_incidents_previous_process',
        'previous_process_id',
        'sanction_processes',
        'RESTRICT',
      ],
      [
        'psc_incidents',
        'FK_psc_incidents_created_by',
        'created_by',
        'users',
        'RESTRICT',
      ],
      [
        'psc_incidents',
        'FK_psc_incidents_updated_by',
        'updated_by',
        'users',
        'RESTRICT',
      ],
      [
        'psc_evidence',
        'FK_psc_evidence_attachment',
        'attachment_id',
        'sanction_attachments',
        'CASCADE',
      ],
      [
        'psc_evidence',
        'FK_psc_evidence_process',
        'sanction_process_id',
        'sanction_processes',
        'RESTRICT',
      ],
    ]) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    }
    await queryRunner.query(PSC_GUARDS);
    await queryRunner.query(ATTACHMENTS_GUARD);

    const [[key, domain, name, description]] = PSC_REGISTRATION_CAPABILITY_SEED;
    await queryRunner.query(
      `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES (${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
    );
    await queryRunner.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT 'ADMINISTRADOR', "id" FROM "capabilities" WHERE "key" = ${quote(key)} ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = PSC_REGISTRATION_CAPABILITY_SEED.map(([key]) => quote(key));
    // `capabilities_guard` impide borrar las de sistema: se suspende solo para revertir.
    await queryRunner.query(`ALTER TABLE "capabilities" DISABLE TRIGGER USER`);
    await queryRunner.query(
      `DELETE FROM "capabilities" WHERE "key" IN (${keys.join(', ')})`,
    );
    await queryRunner.query(`ALTER TABLE "capabilities" ENABLE TRIGGER USER`);

    await queryRunner.query(PREVIOUS_ATTACHMENTS_GUARD);
    await queryRunner.query(
      `DROP TRIGGER psc_evidence_guard ON "psc_evidence"`,
    );
    await queryRunner.query(`DROP FUNCTION psc_evidence_guard()`);
    await queryRunner.query(
      `DROP TRIGGER psc_incidents_guard ON "psc_incidents"`,
    );
    await queryRunner.query(`DROP FUNCTION psc_incidents_guard()`);
    await queryRunner.query(`DROP FUNCTION psc_process_registered(uuid)`);
    await queryRunner.query(`DROP TABLE "psc_evidence"`);
    await queryRunner.query(`DROP TABLE "psc_incidents"`);
    await queryRunner.query(`DROP TYPE "public"."psc_evidence_kind"`);
    await queryRunner.query(`DROP TYPE "public"."psc_offender_capacity"`);
    await queryRunner.query(`DROP TYPE "public"."psc_report_source"`);
    await queryRunner.query(`DROP TYPE "public"."psc_incident_time_kind"`);
    await queryRunner.query(`DROP TABLE "council_authority_settings"`);

    // Los procesos PSC en registro o anulados no existían antes: se cierran.
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" DISABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_process_status_changes" WHERE "from_status" IN ('REGISTERED', 'VOIDED') OR "to_status" IN ('REGISTERED', 'VOIDED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" ENABLE TRIGGER USER`,
    );
    await queryRunner.query(
      `UPDATE "sanction_processes" SET "status" = 'CLOSED' WHERE "status" IN ('REGISTERED', 'VOIDED')`,
    );
    const statuses = PREVIOUS_STATUSES.map(quote).join(', ');
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_process_status_old" AS ENUM(${statuses})`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" DROP DEFAULT`,
    );
    for (const [table, column] of [
      ['sanction_processes', 'status'],
      ['sanction_process_status_changes', 'from_status'],
      ['sanction_process_status_changes', 'to_status'],
    ]) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE "public"."sanction_process_status_old" USING "${column}"::"text"::"public"."sanction_process_status_old"`,
      );
    }
    await queryRunner.query(`DROP TYPE "public"."sanction_process_status"`);
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status_old" RENAME TO "sanction_process_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" SET DEFAULT 'OPEN'`,
    );
  }
}
