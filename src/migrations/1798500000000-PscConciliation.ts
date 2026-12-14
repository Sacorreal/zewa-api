import type { MigrationInterface, QueryRunner } from 'typeorm';
import { addEnumValues, restoreEnum } from './support/enum-migrations';

/**
 * Flujo PSC, conciliación previa ante el comité de convivencia (paso 5.3.1):
 * - Estados `IN_CONCILIATION` (EN CONCILIACIÓN) y `CONCILIATED` (CONCILIADO,
 *   terminal y sin antecedente).
 * - Documentos `CONCILIATION_INVITATION` y `CLOSURE_CONCILIATED`, destinatarios
 *   `COMMITTEE` y `AFFECTED_PARTY` y adjunto `CONCILIATION_RECORD` (acta de la
 *   audiencia o escrito de renuncia).
 * - `conciliation_stage_settings`: habilitación de la etapa por conjunto.
 * - `psc_conciliations`: plazo, fundamento, audiencia y resultado de la etapa
 *   de cada expediente; con resultado es inmutable (`psc_conciliations_guard`).
 * - `psc_conciliation_waiver_links`: enlaces de renuncia de un solo uso (sha256).
 * - `psc_incidents.breached_agreement_process_id`: expediente CONCILIADO cuyo
 *   acuerdo se incumplió (la regla de conciliación lo usa).
 */
const NEW_STATUSES = ['IN_CONCILIATION', 'CONCILIATED'];
const NEW_DOCUMENT_KINDS = ['CONCILIATION_INVITATION', 'CLOSURE_CONCILIATED'];
const NEW_RECIPIENT_ROLES = ['COMMITTEE', 'AFFECTED_PARTY'];
const NEW_ATTACHMENT_ORIGIN = 'CONCILIATION_RECORD';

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
  'REGISTERED',
  'VOIDED',
  'CLASSIFIED',
  'MEASURE_IN_PROGRESS',
  'MEASURE_FULFILLED',
];

const PREVIOUS_DOCUMENT_KINDS = [
  'SUMMONS',
  'SANCTION_RESOLUTION_WITH_DEFENSE',
  'SANCTION_RESOLUTION_WITHOUT_DEFENSE',
  'NO_SANCTION_RESOLUTION',
  'APPEAL_DISMISSED',
  'APPEAL_GRANTED',
  'CLOSURE_EXPIRED_TERMS',
  'CLOSURE_REVOKED',
  'CLOSURE_PAID',
  'ACCOUNTING_ORDER',
  'PSC_OPENING_ORDER',
  'CLOSURE_MEASURE_FULFILLED',
];

const PREVIOUS_RECIPIENT_ROLES = [
  'OWNER',
  'PROXY',
  'COUNCIL',
  'ADMINISTRATOR',
  'ACCOUNTANT',
  'LESSEE',
  'OWNER_COPY',
  'PROXY_COPY',
];

const PREVIOUS_ATTACHMENT_ORIGINS = [
  'ADMIN_EVIDENCE',
  'DEFENSE',
  'APPEAL',
  'COUNCIL_SUPPORT',
  'JUDICIAL',
  'PHYSICAL_NOTICE',
];

/** La etapa no se borra; con resultado no cambia; plazo, fundamento y entrada nunca. */
const CONCILIATIONS_GUARD = `
CREATE FUNCTION psc_conciliations_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'La conciliación de un expediente no se elimina';
  END IF;
  IF OLD.outcome IS NOT NULL THEN
    RAISE EXCEPTION 'La conciliación con resultado registrado no se modifica';
  END IF;
  IF NEW.sanction_process_id IS DISTINCT FROM OLD.sanction_process_id
    OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.entered_on IS DISTINCT FROM OLD.entered_on
    OR NEW.term_days IS DISTINCT FROM OLD.term_days
    OR NEW.deadline IS DISTINCT FROM OLD.deadline
    OR NEW.basis IS DISTINCT FROM OLD.basis THEN
    RAISE EXCEPTION 'Los datos fijados al entrar en conciliación no cambian';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER psc_conciliations_guard
BEFORE UPDATE OR DELETE ON psc_conciliations
FOR EACH ROW EXECUTE FUNCTION psc_conciliations_guard();
`;

export class PscConciliation1798500000000 implements MigrationInterface {
  name = 'PscConciliation1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await addEnumValues(queryRunner, 'sanction_process_status', NEW_STATUSES);
    await addEnumValues(
      queryRunner,
      'sanction_document_kind',
      NEW_DOCUMENT_KINDS,
    );
    await addEnumValues(
      queryRunner,
      'sanction_recipient_role',
      NEW_RECIPIENT_ROLES,
    );
    await addEnumValues(queryRunner, 'sanction_attachment_origin', [
      NEW_ATTACHMENT_ORIGIN,
    ]);

    await queryRunner.query(
      `CREATE TABLE "conciliation_stage_settings" ("tenant_id" uuid NOT NULL, "enabled" boolean NOT NULL, "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_conciliation_stage_settings" PRIMARY KEY ("tenant_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "conciliation_stage_settings" ADD CONSTRAINT "FK_conciliation_stage_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "conciliation_stage_settings" ADD CONSTRAINT "FK_conciliation_stage_settings_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."psc_conciliation_outcome" AS ENUM('AGREEMENT', 'NO_AGREEMENT', 'NO_SHOW', 'WAIVED', 'EXPIRED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."psc_conciliation_waiver_channel" AS ENUM('ONLINE', 'WRITTEN')`,
    );
    await queryRunner.query(
      `CREATE TABLE "psc_conciliations" ("sanction_process_id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "entered_on" date NOT NULL, "term_days" smallint NOT NULL, "deadline" date NOT NULL, "basis" jsonb NOT NULL, "hearing_date" date, "hearing_time" character varying(5), "hearing_place" character varying(300), "schedule_count" smallint NOT NULL DEFAULT 0, "scheduled_by" uuid, "outcome" "public"."psc_conciliation_outcome", "outcome_on" date, "waiver_channel" "public"."psc_conciliation_waiver_channel", "waived_by_name" character varying(200), "waiver_reason" text, "commitments" jsonb NOT NULL DEFAULT '[]'::jsonb, "record_attachment_id" uuid, "recorded_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `CONSTRAINT "PK_psc_conciliations" PRIMARY KEY ("sanction_process_id"), ` +
        `CONSTRAINT "CHK_psc_conciliations_schedule_count" CHECK ("schedule_count" BETWEEN 0 AND 2), ` +
        `CONSTRAINT "CHK_psc_conciliations_hearing" CHECK (("hearing_date" IS NULL AND "hearing_time" IS NULL AND "hearing_place" IS NULL AND "schedule_count" = 0) OR ("hearing_date" IS NOT NULL AND "hearing_time" IS NOT NULL AND "hearing_place" IS NOT NULL AND "schedule_count" > 0)), ` +
        `CONSTRAINT "CHK_psc_conciliations_outcome_on" CHECK (("outcome" IS NULL) = ("outcome_on" IS NULL)), ` +
        `CONSTRAINT "CHK_psc_conciliations_record" CHECK ("outcome" IS NULL OR "outcome" = 'EXPIRED' OR ("outcome" = 'WAIVED' AND "waiver_channel" = 'ONLINE') OR "record_attachment_id" IS NOT NULL), ` +
        `CONSTRAINT "CHK_psc_conciliations_commitments" CHECK (("outcome" = 'AGREEMENT' AND jsonb_array_length("commitments") > 0) OR ("outcome" IS DISTINCT FROM 'AGREEMENT' AND jsonb_array_length("commitments") = 0)), ` +
        `CONSTRAINT "CHK_psc_conciliations_waiver" CHECK (("outcome" = 'WAIVED') = ("waiver_channel" IS NOT NULL)))`,
    );
    for (const [name, column, target] of [
      [
        'FK_psc_conciliations_process',
        'sanction_process_id',
        'sanction_processes',
      ],
      ['FK_psc_conciliations_tenant', 'tenant_id', 'tenants'],
      ['FK_psc_conciliations_scheduled_by', 'scheduled_by', 'users'],
      [
        'FK_psc_conciliations_record',
        'record_attachment_id',
        'sanction_attachments',
      ],
      ['FK_psc_conciliations_recorded_by', 'recorded_by', 'users'],
    ]) {
      await queryRunner.query(
        `ALTER TABLE "psc_conciliations" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
      );
    }
    await queryRunner.query(
      `CREATE INDEX "IDX_psc_conciliations_tenant" ON "psc_conciliations" ("tenant_id")`,
    );
    await queryRunner.query(CONCILIATIONS_GUARD);

    await queryRunner.query(
      `CREATE TABLE "psc_conciliation_waiver_links" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenant_id" uuid NOT NULL, "sanction_process_id" uuid NOT NULL, "token_hash" character varying(64) NOT NULL, "recipient_role" "public"."sanction_recipient_role" NOT NULL, "recipient_name" character varying(200) NOT NULL, "recipient_email" character varying(254) NOT NULL, "used_at" TIMESTAMP WITH TIME ZONE, "superseded_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_psc_conciliation_waiver_links" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_psc_conciliation_waiver_links_token" ON "psc_conciliation_waiver_links" ("token_hash")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_psc_conciliation_waiver_links_process" ON "psc_conciliation_waiver_links" ("sanction_process_id")`,
    );
    // Nombre por defecto de TypeORM para el `@Index()` de `TenantScopedEntity`.
    await queryRunner.query(
      `CREATE INDEX "IDX_cc733bc2c719490a7511bff709" ON "psc_conciliation_waiver_links" ("tenant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "psc_conciliation_waiver_links" ADD CONSTRAINT "FK_psc_conciliation_waiver_links_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "psc_incidents" ADD "breached_agreement_process_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "psc_incidents" ADD CONSTRAINT "FK_psc_incidents_breached_agreement" FOREIGN KEY ("breached_agreement_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "psc_incidents" DROP CONSTRAINT "FK_psc_incidents_breached_agreement"`,
    );
    await queryRunner.query(
      `ALTER TABLE "psc_incidents" DROP COLUMN "breached_agreement_process_id"`,
    );

    await queryRunner.query(`DROP TABLE "psc_conciliation_waiver_links"`);
    await queryRunner.query(`DROP TABLE "psc_conciliations"`);
    await queryRunner.query(`DROP FUNCTION psc_conciliations_guard()`);
    await queryRunner.query(
      `DROP TYPE "public"."psc_conciliation_waiver_channel"`,
    );
    await queryRunner.query(`DROP TYPE "public"."psc_conciliation_outcome"`);
    await queryRunner.query(`DROP TABLE "conciliation_stage_settings"`);

    // Lo que solo existe con la conciliación se quita (con sus entregas y su historial).
    for (const table of [
      'sanction_notifications',
      'sanction_documents',
      'sanction_attachments',
      'sanction_process_status_changes',
    ]) {
      await queryRunner.query(`ALTER TABLE "${table}" DISABLE TRIGGER USER`);
    }
    const documentKinds = NEW_DOCUMENT_KINDS.map((kind) => `'${kind}'`).join(
      ', ',
    );
    const recipientRoles = NEW_RECIPIENT_ROLES.map((role) => `'${role}'`).join(
      ', ',
    );
    const statuses = NEW_STATUSES.map((status) => `'${status}'`).join(', ');
    await queryRunner.query(
      `DELETE FROM "sanction_notifications" WHERE "recipient_role"::text IN (${recipientRoles}) OR "document_id" IN (SELECT "id" FROM "sanction_documents" WHERE "kind"::text IN (${documentKinds}))`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_documents" WHERE "kind"::text IN (${documentKinds})`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_attachments" WHERE "origin"::text = '${NEW_ATTACHMENT_ORIGIN}'`,
    );
    await queryRunner.query(
      `DELETE FROM "sanction_process_status_changes" WHERE "from_status"::text IN (${statuses}) OR "to_status"::text IN (${statuses})`,
    );
    for (const table of [
      'sanction_notifications',
      'sanction_documents',
      'sanction_attachments',
      'sanction_process_status_changes',
    ]) {
      await queryRunner.query(`ALTER TABLE "${table}" ENABLE TRIGGER USER`);
    }
    // Los expedientes en la etapa vuelven a CLASIFICADO; los conciliados, a ANULADO.
    await queryRunner.query(
      `UPDATE "sanction_processes" SET "status" = CASE "status"::text WHEN 'CONCILIATED' THEN 'VOIDED'::"public"."sanction_process_status" ELSE 'CLASSIFIED'::"public"."sanction_process_status" END WHERE "status"::text IN (${statuses})`,
    );

    await restoreEnum(
      queryRunner,
      'sanction_attachment_origin',
      PREVIOUS_ATTACHMENT_ORIGINS,
      [['sanction_attachments', 'origin']],
    );
    await restoreEnum(
      queryRunner,
      'sanction_recipient_role',
      PREVIOUS_RECIPIENT_ROLES,
      [['sanction_notifications', 'recipient_role']],
    );
    await restoreEnum(
      queryRunner,
      'sanction_document_kind',
      PREVIOUS_DOCUMENT_KINDS,
      [['sanction_documents', 'kind']],
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await restoreEnum(
      queryRunner,
      'sanction_process_status',
      PREVIOUS_STATUSES,
      [
        ['sanction_processes', 'status'],
        ['sanction_process_status_changes', 'from_status'],
        ['sanction_process_status_changes', 'to_status'],
      ],
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" SET DEFAULT 'OPEN'`,
    );
  }
}
