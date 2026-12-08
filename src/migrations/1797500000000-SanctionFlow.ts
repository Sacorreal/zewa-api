import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Expediente sancionatorio común (IPA y PSC): estados del flujo, datos y
 * plazos del expediente, archivos, escritos, documentos, notificaciones,
 * decisiones del Consejo por etapa, cronograma y valor de la sanción IPA.
 *
 * - Historial de estados, documentos, escritos, fallos y notificaciones
 *   físicas solo se insertan (`sanction_records_guard`).
 * - `sanction_case_files_guard`: el expediente no se borra y lo fijado al
 *   abrirlo (motivo, propietarios, ubicación, asamblea, plazos) no cambia.
 * - `sanction_attachments_guard`: un archivo confirmado no se edita ni se borra.
 * - Capacidades del flujo y su reparto por rol (tabla de roles del
 *   requerimiento): el administrador no decide por el Consejo, no pide la
 *   asistencia IA ni registra pagos.
 */
export const SANCTION_FLOW_CAPABILITY_SEED = [
  [
    'sanctions.settings.manage',
    'sanctions',
    'Configurar el valor de la sanción IPA',
    'Definir el valor base de la sanción por inasistencia (cuotas o porcentaje) y su fundamento.',
  ],
  [
    'sanctions.ipa.open',
    'sanctions',
    'Abrir procesos IPA',
    'Armar el listado de unidades de una asamblea y abrir sus procesos por inasistencia.',
  ],
  [
    'sanctions.council.decide',
    'sanctions',
    'Decidir como Consejo de Administración',
    'Registrar las decisiones del Consejo sobre descargos y recursos, la impugnación judicial y su fallo.',
  ],
  [
    'sanctions.notices.manage',
    'sanctions',
    'Registrar notificaciones físicas',
    'Registrar la entrega física de un documento del expediente con su soporte.',
  ],
  [
    'sanctions.accounting.charge',
    'sanctions',
    'Registrar el cargue contable',
    'Marcar como cargada en contabilidad la sanción en firme.',
  ],
  [
    'sanctions.payments.manage',
    'sanctions',
    'Registrar pagos de sanciones',
    'Marcar una sanción como pendiente de pago o pagada con su soporte contable.',
  ],
] as const;

/**
 * Excepción a «ADMINISTRADOR recibe todas las de sistema»: decidir por el
 * Consejo, pedir la asistencia IA y registrar pagos no son del administrador.
 */
export const ADMINISTRATOR_EXCLUDED_CAPABILITIES: readonly string[] = [
  'sanctions.council.decide',
  'sanctions.payments.manage',
  'defense-analysis.manage',
];

const isSeeded = (key: string) =>
  SANCTION_FLOW_CAPABILITY_SEED.some(([seeded]) => seeded === key);

/** Capacidades que se otorgan por rol en esta migración. */
export const SANCTION_FLOW_ROLE_GRANTS: Record<string, readonly string[]> = {
  ADMINISTRADOR: SANCTION_FLOW_CAPABILITY_SEED.map(([key]) => key).filter(
    (key) => !ADMINISTRATOR_EXCLUDED_CAPABILITIES.includes(key),
  ),
  CONSEJO_ADMINISTRACION: [
    'sanctions.view',
    'sanctions.ipa.open',
    'sanctions.council.decide',
    'defense-analysis.manage',
    'fines.view',
    'assemblies.view',
    'structure.view',
  ],
  CONTADOR: ['sanctions.view', 'sanctions.payments.manage', 'fines.view'],
};

/** Lo que el administrador tenía y deja de tener (la asistencia IA es del Consejo). */
const SANCTION_FLOW_ROLE_REVOKES: Record<string, readonly string[]> = {
  ADMINISTRADOR: ADMINISTRATOR_EXCLUDED_CAPABILITIES.filter(
    (key) => !isSeeded(key),
  ),
};

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const keyList = (keys: readonly string[]) => keys.map(quote).join(', ');

const INSERT_ONLY_TABLES = [
  'sanction_process_status_changes',
  'sanction_documents',
  'sanction_submissions',
  'sanction_judicial_rulings',
  'sanction_physical_notices',
];

export class SanctionFlow1797500000000 implements MigrationInterface {
  name = 'SanctionFlow1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."UQ_defense_analyses_running"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP CONSTRAINT "UQ_defense_decisions_sanction_process"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_attachment_origin" AS ENUM('ADMIN_EVIDENCE', 'DEFENSE', 'APPEAL', 'COUNCIL_SUPPORT', 'JUDICIAL', 'PHYSICAL_NOTICE')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_upload_status" AS ENUM('PENDING', 'UPLOADED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_attachments" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "origin" "public"."sanction_attachment_origin" NOT NULL, "storage_key" text NOT NULL, "file_name" character varying(255) NOT NULL, "content_type" character varying(120) NOT NULL, "size_bytes" bigint NOT NULL, "upload_status" "public"."sanction_upload_status" NOT NULL DEFAULT 'PENDING', "uploaded_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_71e203bf33063b26285e852fe1a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1526eb5490f1dda416d585c8f2" ON "sanction_attachments"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sanction_attachments_process" ON "sanction_attachments"  ("sanction_process_id", "origin") `,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_case_files" ("tenant_id" uuid NOT NULL, "sanction_process_id" uuid NOT NULL, "reason" text NOT NULL, "owner_names" text NOT NULL, "owners" jsonb NOT NULL, "unit_location" character varying(160) NOT NULL, "assembly_id" uuid, "assembly_date" date, "terms" jsonb NOT NULL, "summons_notified_on" date, "defense_deadline" date, "council_defense_response_deadline" date, "resolution_number" character varying(30), "resolution_issued_on" date, "resolution_notified_on" date, "appeal_deadline" date, "judicial_deadline" date, "accounting_charge_on" date, "appeal_filed_on" date, "council_response_deadline" date, "appeal_outcome" text, "accounting_voucher" character varying(60), "defense_reminder_sent_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_02e6a7da45dca91e1d5a999acc1" PRIMARY KEY ("sanction_process_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_db34aa2dd6c2cf7ba65c046d79" ON "sanction_case_files"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_document_kind" AS ENUM('SUMMONS', 'SANCTION_RESOLUTION_WITH_DEFENSE', 'SANCTION_RESOLUTION_WITHOUT_DEFENSE', 'NO_SANCTION_RESOLUTION', 'APPEAL_DISMISSED', 'APPEAL_GRANTED', 'CLOSURE_EXPIRED_TERMS', 'CLOSURE_REVOKED', 'CLOSURE_PAID', 'ACCOUNTING_ORDER')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_documents" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "kind" "public"."sanction_document_kind" NOT NULL, "title" character varying(200) NOT NULL, "storage_key" text NOT NULL, "file_name" character varying(255) NOT NULL, "issued_on" date NOT NULL, "variables" jsonb NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_96dcbd1b134ddb02f59fc13f8d0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_116cc2eae3d5c8d64a9fac5b99" ON "sanction_documents"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sanction_documents_process" ON "sanction_documents"  ("sanction_process_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."judicial_ruling_outcome" AS ENUM('CONFIRMS', 'ANNULS')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_judicial_rulings" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "outcome" "public"."judicial_ruling_outcome" NOT NULL, "attachment_id" uuid NOT NULL, "recorded_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_sanction_judicial_rulings_process" UNIQUE ("sanction_process_id"), CONSTRAINT "PK_677f4d93d12b990cd8a29305dad" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d4f643f66e1cfc75183538dc69" ON "sanction_judicial_rulings"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_recipient_role" AS ENUM('OWNER', 'PROXY', 'COUNCIL', 'ADMINISTRATOR', 'ACCOUNTANT')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_delivery_status" AS ENUM('PENDING', 'SENT', 'FAILED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_notifications" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "document_id" uuid, "message" character varying(40) NOT NULL, "recipient_role" "public"."sanction_recipient_role" NOT NULL, "recipient_name" character varying(200) NOT NULL, "recipient_email" character varying(254) NOT NULL, "status" "public"."sanction_delivery_status" NOT NULL DEFAULT 'PENDING', "failure_reason" text, "delivered_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e058a3cc2633853062d038062ed" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2a554656f94529f9c9216a4bc1" ON "sanction_notifications"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sanction_notifications_process" ON "sanction_notifications"  ("sanction_process_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."physical_notice_method" AS ENUM('PERSONAL', 'MAILBOX', 'RECEPTION', 'POSTED_NOTICE')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_physical_notices" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "document_id" uuid NOT NULL, "notified_on" date NOT NULL, "method" "public"."physical_notice_method" NOT NULL, "received_by" character varying(200), "attachment_id" uuid NOT NULL, "recorded_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ac02f7fa39c5a6e036b3ce0e7a3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3893506790960f877af348741f" ON "sanction_physical_notices"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_process_status_changes" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "from_status" "public"."sanction_process_status" NOT NULL, "to_status" "public"."sanction_process_status" NOT NULL, "action" character varying(40) NOT NULL, "actor_user_id" uuid, "reason" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_681039a25e9354b60e6b3771549" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_82e109ca168341314e903c3958" ON "sanction_process_status_changes"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sanction_status_changes_process" ON "sanction_process_status_changes"  ("sanction_process_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_resolution_sequences" ("tenant_id" uuid NOT NULL, "year" integer NOT NULL, "last_number" integer NOT NULL, CONSTRAINT "PK_80d73672a5f72650c427117f102" PRIMARY KEY ("tenant_id", "year"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_submission_kind" AS ENUM('DEFENSE', 'APPEAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_submissions" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "sanction_process_id" uuid NOT NULL, "kind" "public"."sanction_submission_kind" NOT NULL, "statement" text NOT NULL, "submitted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_sanction_submissions_kind" UNIQUE ("sanction_process_id", "kind"), CONSTRAINT "PK_066b69458ddff90fa2745f7cc20" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_65e61f64f76c50a28d8381b5a5" ON "sanction_submissions"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ipa_fine_unit" AS ENUM('INSTALLMENTS', 'PERCENT')`,
    );
    await queryRunner.query(
      `CREATE TABLE "ipa_fine_settings" ("tenant_id" uuid NOT NULL, "unit" "public"."ipa_fine_unit" NOT NULL, "value" smallint NOT NULL, "basis" character varying(500) NOT NULL, "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_08078f51951f296bc65319a4650" PRIMARY KEY ("tenant_id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "sanction_schedules" ("tenant_id" uuid NOT NULL, "council_response_days" smallint NOT NULL, "judicial_margin_days" smallint NOT NULL, "ipa_defense_days" smallint NOT NULL, "psc_defense_days" smallint NOT NULL, "appeal_days" smallint NOT NULL, "committee_conciliation_days" smallint NOT NULL, "updated_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e2c373c72d890c687f7b0a1ceca" PRIMARY KEY ("tenant_id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."defense_stage" AS ENUM('DEFENSE', 'APPEAL')`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_analyses" ADD "stage" "public"."defense_stage" NOT NULL DEFAULT 'DEFENSE'`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."council_decision_stage" AS ENUM('DEFENSE', 'NO_DEFENSE', 'APPEAL')`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD "stage" "public"."council_decision_stage" NOT NULL DEFAULT 'DEFENSE'`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ALTER COLUMN "stage" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD "minutes_number" character varying(60) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD "session_date" date NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'PENDING_NOTIFICATION'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'AWAITING_DEFENSE'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'DEFENSE_REVIEW'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'AWAITING_RESOLUTION'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'RESOLUTION_NOTIFICATION'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'APPEAL_WINDOW'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'APPEAL_REVIEW'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'JUDICIAL_WINDOW'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'JUDICIAL_INQUIRY'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'JUDICIAL_SUSPENDED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'FIRM'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'CHARGE_ORDERED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'CHARGED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'PENDING_PAYMENT'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'PAID'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'REVOKED'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status" ADD VALUE 'EXPIRED_TERMS'`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP CONSTRAINT "FK_defense_decisions_analysis"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ALTER COLUMN "analysis_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."defense_decision_type" ADD VALUE 'DISMISS_APPEAL'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."defense_decision_type" ADD VALUE 'GRANT_APPEAL'`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ALTER COLUMN "final_comment" DROP NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_defense_analyses_running" ON "defense_analyses"  ("tenant_id", "sanction_process_id", "stage") WHERE "status" = 'RUNNING'`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "UQ_defense_decisions_process_stage" UNIQUE ("tenant_id", "sanction_process_id", "stage")`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "FK_defense_decisions_analysis" FOREIGN KEY ("analysis_id") REFERENCES "defense_analyses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_attachments" ADD CONSTRAINT "FK_sanction_attachments_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_attachments" ADD CONSTRAINT "FK_sanction_attachments_uploaded_by" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD CONSTRAINT "FK_sanction_case_files_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD CONSTRAINT "FK_sanction_case_files_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" ADD CONSTRAINT "FK_sanction_case_files_assembly" FOREIGN KEY ("assembly_id") REFERENCES "assemblies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_documents" ADD CONSTRAINT "FK_sanction_documents_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_judicial_rulings" ADD CONSTRAINT "FK_sanction_judicial_rulings_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_judicial_rulings" ADD CONSTRAINT "FK_sanction_judicial_rulings_attachment" FOREIGN KEY ("attachment_id") REFERENCES "sanction_attachments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_judicial_rulings" ADD CONSTRAINT "FK_sanction_judicial_rulings_recorded_by" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" ADD CONSTRAINT "FK_sanction_notifications_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" ADD CONSTRAINT "FK_sanction_notifications_document" FOREIGN KEY ("document_id") REFERENCES "sanction_documents"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" ADD CONSTRAINT "FK_sanction_physical_notices_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" ADD CONSTRAINT "FK_sanction_physical_notices_document" FOREIGN KEY ("document_id") REFERENCES "sanction_documents"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" ADD CONSTRAINT "FK_sanction_physical_notices_attachment" FOREIGN KEY ("attachment_id") REFERENCES "sanction_attachments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" ADD CONSTRAINT "FK_sanction_physical_notices_recorded_by" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" ADD CONSTRAINT "FK_sanction_status_changes_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" ADD CONSTRAINT "FK_sanction_status_changes_actor" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_resolution_sequences" ADD CONSTRAINT "FK_sanction_resolution_sequences_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" ADD CONSTRAINT "FK_sanction_submissions_process" FOREIGN KEY ("sanction_process_id") REFERENCES "sanction_processes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_fine_settings" ADD CONSTRAINT "FK_ipa_fine_settings_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_fine_settings" ADD CONSTRAINT "FK_ipa_fine_settings_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" ADD CONSTRAINT "FK_sanction_schedules_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" ADD CONSTRAINT "FK_sanction_schedules_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await createGuards(queryRunner);
    await seedCapabilities(queryRunner);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await removeCapabilities(queryRunner);
    await dropGuards(queryRunner);
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" DROP CONSTRAINT "FK_sanction_schedules_updated_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_schedules" DROP CONSTRAINT "FK_sanction_schedules_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_fine_settings" DROP CONSTRAINT "FK_ipa_fine_settings_updated_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ipa_fine_settings" DROP CONSTRAINT "FK_ipa_fine_settings_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_submissions" DROP CONSTRAINT "FK_sanction_submissions_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_resolution_sequences" DROP CONSTRAINT "FK_sanction_resolution_sequences_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" DROP CONSTRAINT "FK_sanction_status_changes_actor"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_process_status_changes" DROP CONSTRAINT "FK_sanction_status_changes_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" DROP CONSTRAINT "FK_sanction_physical_notices_recorded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" DROP CONSTRAINT "FK_sanction_physical_notices_attachment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" DROP CONSTRAINT "FK_sanction_physical_notices_document"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_physical_notices" DROP CONSTRAINT "FK_sanction_physical_notices_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" DROP CONSTRAINT "FK_sanction_notifications_document"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_notifications" DROP CONSTRAINT "FK_sanction_notifications_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_judicial_rulings" DROP CONSTRAINT "FK_sanction_judicial_rulings_recorded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_judicial_rulings" DROP CONSTRAINT "FK_sanction_judicial_rulings_attachment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_judicial_rulings" DROP CONSTRAINT "FK_sanction_judicial_rulings_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_documents" DROP CONSTRAINT "FK_sanction_documents_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP CONSTRAINT "FK_sanction_case_files_assembly"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP CONSTRAINT "FK_sanction_case_files_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_case_files" DROP CONSTRAINT "FK_sanction_case_files_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_attachments" DROP CONSTRAINT "FK_sanction_attachments_uploaded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_attachments" DROP CONSTRAINT "FK_sanction_attachments_process"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP CONSTRAINT "FK_defense_decisions_analysis"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP CONSTRAINT "UQ_defense_decisions_process_stage"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_defense_analyses_running"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ALTER COLUMN "final_comment" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."defense_decision_type_old" AS ENUM('IMPOSE', 'NOT_IMPOSE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ALTER COLUMN "decision" TYPE "public"."defense_decision_type_old" USING "decision"::"text"::"public"."defense_decision_type_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."defense_decision_type"`);
    await queryRunner.query(
      `ALTER TYPE "public"."defense_decision_type_old" RENAME TO "defense_decision_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ALTER COLUMN "analysis_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "FK_defense_decisions_analysis" FOREIGN KEY ("analysis_id") REFERENCES "defense_analyses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP COLUMN "session_date"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP COLUMN "minutes_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" DROP COLUMN "stage"`,
    );
    await queryRunner.query(`DROP TYPE "public"."council_decision_stage"`);
    await queryRunner.query(
      `ALTER TABLE "defense_analyses" DROP COLUMN "stage"`,
    );
    await queryRunner.query(`DROP TYPE "public"."defense_stage"`);
    await queryRunner.query(`DROP TABLE "sanction_schedules"`);
    await queryRunner.query(`DROP TABLE "ipa_fine_settings"`);
    await queryRunner.query(`DROP TYPE "public"."ipa_fine_unit"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_65e61f64f76c50a28d8381b5a5"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_submissions"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_submission_kind"`);
    await queryRunner.query(`DROP TABLE "sanction_resolution_sequences"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_sanction_status_changes_process"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_82e109ca168341314e903c3958"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_process_status_changes"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3893506790960f877af348741f"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_physical_notices"`);
    await queryRunner.query(`DROP TYPE "public"."physical_notice_method"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_sanction_notifications_process"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2a554656f94529f9c9216a4bc1"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_notifications"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_delivery_status"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_recipient_role"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d4f643f66e1cfc75183538dc69"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_judicial_rulings"`);
    await queryRunner.query(`DROP TYPE "public"."judicial_ruling_outcome"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_sanction_documents_process"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_116cc2eae3d5c8d64a9fac5b99"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_documents"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_document_kind"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_db34aa2dd6c2cf7ba65c046d79"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_case_files"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_sanction_attachments_process"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1526eb5490f1dda416d585c8f2"`,
    );
    await queryRunner.query(`DROP TABLE "sanction_attachments"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_upload_status"`);
    await queryRunner.query(`DROP TYPE "public"."sanction_attachment_origin"`);
    await queryRunner.query(
      `ALTER TABLE "defense_decisions" ADD CONSTRAINT "UQ_defense_decisions_sanction_process" UNIQUE ("tenant_id", "sanction_process_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_defense_analyses_running" ON "defense_analyses" USING btree ("sanction_process_id", "tenant_id") WHERE (status = 'RUNNING'::defense_analysis_status)`,
    );
    await queryRunner.query(
      `UPDATE "sanction_processes" SET "status" = 'OPEN' WHERE "status" NOT IN ('OPEN', 'CLOSED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sanction_process_status_old" AS ENUM('OPEN', 'CLOSED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "sanction_processes" ALTER COLUMN "status" TYPE "public"."sanction_process_status_old" USING "status"::"text"::"public"."sanction_process_status_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."sanction_process_status"`);
    await queryRunner.query(
      `ALTER TYPE "public"."sanction_process_status_old" RENAME TO "sanction_process_status"`,
    );
  }
}

async function createGuards(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`
    CREATE FUNCTION sanction_records_guard() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'Los registros del expediente sancionatorio no se modifican ni se eliminan';
    END;
    $$ LANGUAGE plpgsql`);
  for (const table of INSERT_ONLY_TABLES) {
    await queryRunner.query(
      `CREATE TRIGGER ${table}_guard BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION sanction_records_guard()`,
    );
  }

  await queryRunner.query(`
    CREATE FUNCTION sanction_case_files_guard() RETURNS trigger AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'El expediente sancionatorio no se elimina';
      END IF;
      IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
        OR NEW.sanction_process_id IS DISTINCT FROM OLD.sanction_process_id
        OR NEW.reason IS DISTINCT FROM OLD.reason
        OR NEW.owner_names IS DISTINCT FROM OLD.owner_names
        OR NEW.owners IS DISTINCT FROM OLD.owners
        OR NEW.unit_location IS DISTINCT FROM OLD.unit_location
        OR NEW.assembly_id IS DISTINCT FROM OLD.assembly_id
        OR NEW.assembly_date IS DISTINCT FROM OLD.assembly_date
        OR NEW.terms IS DISTINCT FROM OLD.terms THEN
        RAISE EXCEPTION 'Los datos fijados al abrir el expediente no cambian';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql`);
  await queryRunner.query(
    `CREATE TRIGGER sanction_case_files_guard BEFORE UPDATE OR DELETE ON "sanction_case_files" FOR EACH ROW EXECUTE FUNCTION sanction_case_files_guard()`,
  );

  await queryRunner.query(`
    CREATE FUNCTION sanction_attachments_guard() RETURNS trigger AS $$
    BEGIN
      IF OLD.upload_status = 'UPLOADED' THEN
        RAISE EXCEPTION 'Un archivo confirmado del expediente no se modifica ni se elimina';
      END IF;
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql`);
  await queryRunner.query(
    `CREATE TRIGGER sanction_attachments_guard BEFORE UPDATE OR DELETE ON "sanction_attachments" FOR EACH ROW EXECUTE FUNCTION sanction_attachments_guard()`,
  );
}

async function dropGuards(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(
    `DROP TRIGGER sanction_attachments_guard ON "sanction_attachments"`,
  );
  await queryRunner.query(`DROP FUNCTION sanction_attachments_guard()`);
  await queryRunner.query(
    `DROP TRIGGER sanction_case_files_guard ON "sanction_case_files"`,
  );
  await queryRunner.query(`DROP FUNCTION sanction_case_files_guard()`);
  for (const table of INSERT_ONLY_TABLES) {
    await queryRunner.query(`DROP TRIGGER ${table}_guard ON "${table}"`);
  }
  await queryRunner.query(`DROP FUNCTION sanction_records_guard()`);
}

async function seedCapabilities(queryRunner: QueryRunner): Promise<void> {
  const values = SANCTION_FLOW_CAPABILITY_SEED.map(
    ([key, domain, name, description]) =>
      `(${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
  ).join(', ');
  await queryRunner.query(
    `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES ${values}`,
  );
  for (const [role, keys] of Object.entries(SANCTION_FLOW_ROLE_GRANTS)) {
    await queryRunner.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT ${quote(role)}, "id" FROM "capabilities" WHERE "key" IN (${keyList(keys)}) ON CONFLICT DO NOTHING`,
    );
  }
  for (const [role, keys] of Object.entries(SANCTION_FLOW_ROLE_REVOKES)) {
    await queryRunner.query(
      `DELETE FROM "role_capabilities" WHERE "role_code" = ${quote(role)} AND "capability_id" IN (SELECT "id" FROM "capabilities" WHERE "key" IN (${keyList(keys)}))`,
    );
  }
}

async function removeCapabilities(queryRunner: QueryRunner): Promise<void> {
  for (const [role, keys] of Object.entries(SANCTION_FLOW_ROLE_REVOKES)) {
    await queryRunner.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT ${quote(role)}, "id" FROM "capabilities" WHERE "key" IN (${keyList(keys)}) ON CONFLICT DO NOTHING`,
    );
  }
  const previousKeys = Object.values(SANCTION_FLOW_ROLE_GRANTS)
    .flat()
    .filter((key) => !isSeeded(key));
  for (const role of ['CONSEJO_ADMINISTRACION', 'CONTADOR']) {
    await queryRunner.query(
      `DELETE FROM "role_capabilities" WHERE "role_code" = ${quote(role)} AND "capability_id" IN (SELECT "id" FROM "capabilities" WHERE "key" IN (${keyList(previousKeys)}))`,
    );
  }
  const seeded = SANCTION_FLOW_CAPABILITY_SEED.map(([key]) => key);
  // `capabilities_guard` impide borrar las de sistema: se suspende solo para revertir.
  await queryRunner.query(`ALTER TABLE "capabilities" DISABLE TRIGGER USER`);
  await queryRunner.query(
    `DELETE FROM "capabilities" WHERE "key" IN (${keyList(seeded)})`,
  );
  await queryRunner.query(`ALTER TABLE "capabilities" ENABLE TRIGGER USER`);
}
