import { MigrationInterface, QueryRunner } from 'typeorm';

/** Catálogo inicial de roles (requerimiento ROLES, sección 3). */
export const ROLE_SEED = [
  {
    code: 'ADMINISTRADOR',
    name: 'Administrador',
    description: 'Gestiona la operación administrativa de la copropiedad.',
  },
  {
    code: 'CONTADOR',
    name: 'Contador',
    description:
      'Gestiona y consulta la información contable y financiera según sus atribuciones.',
  },
  {
    code: 'REVISOR_FISCAL',
    name: 'Revisor fiscal',
    description:
      'Accede a la información necesaria para ejercer las funciones de fiscalización y revisión.',
  },
  {
    code: 'PROVEEDOR',
    name: 'Proveedor',
    description:
      'Persona o empresa que presta servicios o suministra bienes a la copropiedad.',
  },
  {
    code: 'OPERADOR',
    name: 'Operador',
    description:
      'Usuario encargado de ejecutar actividades operativas y administrativas delegadas.',
  },
  {
    code: 'RESIDENTE',
    name: 'Residente',
    description:
      'Persona que habita una unidad inmobiliaria de la copropiedad.',
  },
  {
    code: 'PROPIETARIO',
    name: 'Propietario',
    description:
      'Persona natural o jurídica titular de derechos de propiedad sobre una o varias unidades inmobiliarias.',
  },
  {
    code: 'APODERADO',
    name: 'Apoderado',
    description:
      'Persona autorizada para actuar en representación de un propietario, dentro del alcance de un poder o autorización.',
  },
  {
    code: 'CONSEJO_ADMINISTRACION',
    name: 'Miembro del consejo de administración',
    description:
      'Persona que integra el consejo de administración de la copropiedad.',
  },
  {
    code: 'COMITE_CONVIVENCIA',
    name: 'Miembro del comité de convivencia',
    description:
      'Persona que integra el comité de convivencia de la copropiedad.',
  },
] as const;

/**
 * Capacidades que consulta el código (`Capability` en
 * `modules/authorization/capability-keys.ts`). ADMINISTRADOR recibe todas;
 * los demás roles, ninguna (seguridad por defecto).
 */
export const SYSTEM_CAPABILITY_SEED = [
  [
    'tenant.profile.view',
    'tenant',
    'Consultar el perfil del conjunto',
    'Ver los datos generales y el logo de la copropiedad.',
  ],
  [
    'tenant.profile.manage',
    'tenant',
    'Editar el perfil del conjunto',
    'Modificar los datos generales y el logo de la copropiedad.',
  ],
  [
    'tenant.documents.view',
    'tenant',
    'Consultar el contexto documental',
    'Ver los documentos de contexto del conjunto y de ZEWA.',
  ],
  [
    'tenant.documents.manage',
    'tenant',
    'Gestionar el contexto documental',
    'Agregar, editar y eliminar los documentos de contexto del conjunto.',
  ],
  [
    'structure.view',
    'properties',
    'Consultar la estructura del conjunto',
    'Ver las agrupaciones y unidades registradas.',
  ],
  [
    'properties.view',
    'properties',
    'Consultar inmuebles',
    'Ver los inmuebles, su coeficiente y su ocupación.',
  ],
  [
    'properties.manage',
    'properties',
    'Gestionar inmuebles',
    'Registrar coeficientes y ocupación de los inmuebles.',
  ],
  [
    'census.view',
    'census',
    'Consultar el censo',
    'Ver propietarios y arrendatarios de cada inmueble.',
  ],
  [
    'census.manage',
    'census',
    'Gestionar el censo',
    'Registrar, editar, retirar e importar personas del censo.',
  ],
  [
    'assemblies.view',
    'assemblies',
    'Consultar asambleas',
    'Ver los expedientes de las asambleas generales.',
  ],
  [
    'assemblies.manage',
    'assemblies',
    'Gestionar asambleas',
    'Crear expedientes, cargar documentos y poderes y cerrar asambleas.',
  ],
  [
    'council.view',
    'council',
    'Consultar el consejo',
    'Ver los nombramientos vigentes y el historial del consejo.',
  ],
  [
    'council.manage',
    'council',
    'Gestionar el consejo',
    'Nombrar, cambiar de cargo, reenviar y retirar miembros del consejo.',
  ],
  [
    'sanctions.view',
    'sanctions',
    'Consultar procesos sancionatorios',
    'Ver los procesos sancionatorios del conjunto.',
  ],
  [
    'sanctions.manage',
    'sanctions',
    'Gestionar procesos sancionatorios',
    'Crear y tramitar procesos sancionatorios.',
  ],
  [
    'sanctions.numbering.manage',
    'sanctions',
    'Configurar la numeración',
    'Fijar el consecutivo de los procesos sancionatorios.',
  ],
  [
    'defense-analysis.manage',
    'sanctions',
    'Analizar descargos',
    'Solicitar el análisis de descargos, editar el concepto y registrar la decisión.',
  ],
  [
    'members.view',
    'members',
    'Consultar roles y responsabilidades',
    'Ver las personas del conjunto, sus roles vigentes y su historial.',
  ],
  [
    'members.manage',
    'members',
    'Gestionar membresías',
    'Suspender, reactivar o finalizar la vinculación de una persona con el conjunto.',
  ],
  [
    'roles.assign',
    'members',
    'Asignar roles',
    'Vincular personas y asignar, modificar o revocar los roles del catálogo.',
  ],
  [
    'proxy-authorizations.manage',
    'members',
    'Gestionar apoderados',
    'Registrar, verificar y revocar autorizaciones de apoderado.',
  ],
] as const;

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

/**
 * Roles por membresía con vigencia e historial, catálogo de capacidades y
 * relaciones complementarias (requerimiento ROLES).
 *
 * - `membership_roles.role` pasa del enum a `varchar` con FK a `roles`: el
 *   catálogo vive en una tabla editable por el SUPERADMIN.
 * - Asignaciones con vigencia y revocación lógica; única ACTIVE por rol.
 * - Triggers: `membership_roles_guard` (identidad inmutable, revocadas
 *   inmutables, solo se borran las de membresías pendientes),
 *   `capabilities_guard` (las de sistema no se borran ni cambian de clave) y
 *   `proxy_authorizations_guard` (no se borran, revocadas inmutables).
 */
export class RolesAndCapabilities1797100000000 implements MigrationInterface {
  name = 'RolesAndCapabilities1797100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."membership_status" ADD VALUE IF NOT EXISTS 'SUSPENDED' BEFORE 'REVOKED'`,
    );

    // Catálogo de roles.
    await queryRunner.query(
      `CREATE TABLE "roles" ("code" character varying(40) NOT NULL, "name" character varying(80) NOT NULL, "description" character varying(500) NOT NULL DEFAULT '', "is_active" boolean NOT NULL DEFAULT true, "is_system" boolean NOT NULL DEFAULT true, "sort_order" smallint NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f6d54f95c31b73fb1bdd8e91d0c" PRIMARY KEY ("code"))`,
    );
    const roleValues = ROLE_SEED.map(
      ({ code, name, description }, index) =>
        `(${quote(code)}, ${quote(name)}, ${quote(description)}, ${index + 1})`,
    ).join(', ');
    await queryRunner.query(
      `INSERT INTO "roles" ("code", "name", "description", "sort_order") VALUES ${roleValues}`,
    );

    // Catálogo de capacidades.
    await queryRunner.query(
      `CREATE TABLE "capabilities" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "key" character varying(80) NOT NULL, "domain" character varying(40) NOT NULL, "name" character varying(120) NOT NULL, "description" character varying(500) NOT NULL DEFAULT '', "is_system" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_capabilities_key" UNIQUE ("key"), CONSTRAINT "PK_c94fe6cafdb7646522a915893fd" PRIMARY KEY ("id"))`,
    );
    const capabilityValues = SYSTEM_CAPABILITY_SEED.map(
      ([key, domain, name, description]) =>
        `(${quote(key)}, ${quote(domain)}, ${quote(name)}, ${quote(description)}, true)`,
    ).join(', ');
    await queryRunner.query(
      `INSERT INTO "capabilities" ("key", "domain", "name", "description", "is_system") VALUES ${capabilityValues}`,
    );
    await queryRunner.query(
      `CREATE TABLE "role_capabilities" ("role_code" character varying(40) NOT NULL, "capability_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_26eaa4ca7c4a953bdad04c809eb" PRIMARY KEY ("role_code", "capability_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_capabilities" ADD CONSTRAINT "FK_role_capabilities_role" FOREIGN KEY ("role_code") REFERENCES "roles"("code") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_capabilities" ADD CONSTRAINT "FK_role_capabilities_capability" FOREIGN KEY ("capability_id") REFERENCES "capabilities"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `INSERT INTO "role_capabilities" ("role_code", "capability_id") SELECT 'ADMINISTRADOR', "id" FROM "capabilities" WHERE "is_system"`,
    );
    await queryRunner.query(`
      CREATE FUNCTION capabilities_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF OLD.is_system THEN
            RAISE EXCEPTION 'Las capacidades de sistema no se eliminan';
          END IF;
          RETURN OLD;
        END IF;
        IF NEW.is_system IS DISTINCT FROM OLD.is_system
          OR (OLD.is_system AND NEW.key IS DISTINCT FROM OLD.key) THEN
          RAISE EXCEPTION 'La clave de una capacidad de sistema no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER capabilities_guard BEFORE UPDATE OR DELETE ON "capabilities" FOR EACH ROW EXECUTE FUNCTION capabilities_guard()`,
    );

    // Asignaciones con vigencia e historial.
    await queryRunner.query(
      `ALTER TABLE "membership_roles" DROP CONSTRAINT "UQ_membership_roles_membership_role"`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ALTER COLUMN "role" TYPE character varying(40) USING "role"::text`,
    );
    await queryRunner.query(`DROP TYPE "public"."membership_role_name"`);
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ADD CONSTRAINT "FK_membership_roles_role" FOREIGN KEY ("role") REFERENCES "roles"("code") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."role_assignment_status" AS ENUM('ACTIVE', 'REVOKED')`,
    );
    await queryRunner.query(`ALTER TABLE "membership_roles"
      ADD "status" "public"."role_assignment_status" NOT NULL DEFAULT 'ACTIVE',
      ADD "starts_on" date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Bogota')::date,
      ADD "ends_on" date,
      ADD "notes" character varying(500),
      ADD "assigned_by" uuid,
      ADD "revoked_at" TIMESTAMP WITH TIME ZONE,
      ADD "revoked_by" uuid,
      ADD "revocation_reason" character varying(500),
      ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
    await queryRunner.query(
      `UPDATE "membership_roles" SET "starts_on" = ("created_at" AT TIME ZONE 'America/Bogota')::date`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ADD CONSTRAINT "CHK_membership_roles_period" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on")`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ADD CONSTRAINT "FK_membership_roles_assigned_by" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ADD CONSTRAINT "FK_membership_roles_revoked_by" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_membership_roles_active" ON "membership_roles" ("membership_id", "role") WHERE "status" = 'ACTIVE'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_membership_roles_role" ON "membership_roles" ("role")`,
    );
    await queryRunner.query(`
      CREATE FUNCTION membership_roles_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          IF EXISTS (SELECT 1 FROM memberships m
                     WHERE m.id = OLD.membership_id AND m.status <> 'PENDING') THEN
            RAISE EXCEPTION 'Las asignaciones de roles no se eliminan; se revocan';
          END IF;
          RETURN OLD;
        END IF;
        IF NEW.membership_id IS DISTINCT FROM OLD.membership_id
          OR NEW.role IS DISTINCT FROM OLD.role
          OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
          OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'La identificación de una asignación de rol no se modifica';
        END IF;
        IF OLD.status = 'REVOKED' THEN
          RAISE EXCEPTION 'Una asignación de rol revocada no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER membership_roles_guard BEFORE UPDATE OR DELETE ON "membership_roles" FOR EACH ROW EXECUTE FUNCTION membership_roles_guard()`,
    );

    // Contrato o nombramiento que respalda un rol.
    await queryRunner.query(
      `CREATE TYPE "public"."contract_counterparty_type" AS ENUM('PERSON', 'COMPANY')`,
    );
    await queryRunner.query(
      `CREATE TABLE "role_assignment_contracts" ("tenant_id" uuid NOT NULL, "membership_role_id" uuid NOT NULL, "counterparty_type" "public"."contract_counterparty_type" NOT NULL, "counterparty_name" character varying(200) NOT NULL, "counterparty_tax_id" character varying(30), "subject" character varying(500) NOT NULL, "contract_reference" character varying(100), "document_key" text, "document_name" character varying(255), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_2f00bc6f939d4b5af5e427aa6ac" PRIMARY KEY ("membership_role_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2a2a30d3484f677188e925a623" ON "role_assignment_contracts" ("tenant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_assignment_contracts" ADD CONSTRAINT "FK_role_assignment_contracts_assignment" FOREIGN KEY ("membership_role_id") REFERENCES "membership_roles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Autorizaciones de apoderado.
    await queryRunner.query(
      `CREATE TYPE "public"."proxy_authorization_scope" AS ENUM('ASSEMBLY_REPRESENTATION', 'ADMINISTRATIVE_PROCEDURES', 'GENERAL')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."proxy_authorization_status" AS ENUM('ACTIVE', 'REVOKED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "proxy_authorizations" ("tenant_id" uuid NOT NULL, "id" uuid NOT NULL DEFAULT gen_random_uuid(), "attorney_membership_id" uuid NOT NULL, "owner_membership_id" uuid, "owner_name" character varying(201) NOT NULL, "property_id" uuid NOT NULL, "scope" "public"."proxy_authorization_scope" NOT NULL, "scope_details" character varying(500), "document_key" text NOT NULL, "document_name" character varying(255) NOT NULL, "valid_from" date NOT NULL, "valid_until" date NOT NULL, "status" "public"."proxy_authorization_status" NOT NULL DEFAULT 'ACTIVE', "created_by" uuid NOT NULL, "revoked_at" TIMESTAMP WITH TIME ZONE, "revoked_by" uuid, "revocation_reason" character varying(500), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_proxy_authorizations_period" CHECK ("valid_until" >= "valid_from"), CONSTRAINT "PK_e185d83aeff6abc941706aeb8c1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2370f106c0fa3c7583d144eb2c" ON "proxy_authorizations" ("tenant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_proxy_authorizations_attorney" ON "proxy_authorizations" ("tenant_id", "attorney_membership_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_proxy_authorizations_property" ON "proxy_authorizations" ("tenant_id", "property_id")`,
    );
    for (const [constraint, column, target, onDelete] of [
      ['FK_proxy_authorizations_tenant', 'tenant_id', 'tenants', 'RESTRICT'],
      [
        'FK_proxy_authorizations_attorney',
        'attorney_membership_id',
        'memberships',
        'RESTRICT',
      ],
      [
        'FK_proxy_authorizations_owner',
        'owner_membership_id',
        'memberships',
        'SET NULL',
      ],
      [
        'FK_proxy_authorizations_property',
        'property_id',
        'properties',
        'RESTRICT',
      ],
      ['FK_proxy_authorizations_created_by', 'created_by', 'users', 'RESTRICT'],
      ['FK_proxy_authorizations_revoked_by', 'revoked_by', 'users', 'RESTRICT'],
    ]) {
      await queryRunner.query(
        `ALTER TABLE "proxy_authorizations" ADD CONSTRAINT "${constraint}" FOREIGN KEY ("${column}") REFERENCES "${target}"("id") ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    }
    await queryRunner.query(`
      CREATE FUNCTION proxy_authorizations_guard() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Las autorizaciones de apoderado no se eliminan; se revocan';
        END IF;
        IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
          OR NEW.attorney_membership_id IS DISTINCT FROM OLD.attorney_membership_id
          OR NEW.property_id IS DISTINCT FROM OLD.property_id
          OR NEW.owner_name IS DISTINCT FROM OLD.owner_name
          OR NEW.document_key IS DISTINCT FROM OLD.document_key
          OR NEW.created_by IS DISTINCT FROM OLD.created_by
          OR (NEW.owner_membership_id IS DISTINCT FROM OLD.owner_membership_id
              AND NEW.owner_membership_id IS NOT NULL) THEN
          RAISE EXCEPTION 'La identificación de una autorización de apoderado no se modifica';
        END IF;
        IF OLD.status = 'REVOKED' AND (
          NEW.status IS DISTINCT FROM OLD.status
          OR NEW.scope IS DISTINCT FROM OLD.scope
          OR NEW.valid_from IS DISTINCT FROM OLD.valid_from
          OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
          OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
          OR NEW.revocation_reason IS DISTINCT FROM OLD.revocation_reason) THEN
          RAISE EXCEPTION 'Una autorización de apoderado revocada no se modifica';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(
      `CREATE TRIGGER proxy_authorizations_guard BEFORE UPDATE OR DELETE ON "proxy_authorizations" FOR EACH ROW EXECUTE FUNCTION proxy_authorizations_guard()`,
    );

    // Periodo del consejo y rol de quienes ya aceptaron su nombramiento.
    await queryRunner.query(
      `ALTER TABLE "council_members" ADD "term_starts_on" date, ADD "term_ends_on" date`,
    );
    await queryRunner.query(
      `UPDATE "council_members" SET "term_starts_on" = (COALESCE("responded_at", "created_at") AT TIME ZONE 'America/Bogota')::date WHERE "status" = 'ACTIVE'`,
    );
    await queryRunner.query(
      `INSERT INTO "membership_roles" ("membership_id", "role", "starts_on") SELECT "membership_id", 'CONSEJO_ADMINISTRACION', "term_starts_on" FROM "council_members" WHERE "status" = 'ACTIVE' AND "membership_id" IS NOT NULL ON CONFLICT DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const legacy = `('ADMINISTRADOR', 'RESIDENTE', 'PROPIETARIO')`;
    const [{ count }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS count FROM "membership_roles" WHERE "role" NOT IN ${legacy} OR "status" = 'REVOKED'`,
    )) as { count: number }[];
    const [{ suspended }] = (await queryRunner.query(
      `SELECT COUNT(*)::int AS suspended FROM "memberships" WHERE "status" = 'SUSPENDED'`,
    )) as { suspended: number }[];
    if (count > 0 || suspended > 0) {
      throw new Error(
        'No se puede revertir: hay asignaciones de roles nuevos o revocadas, o membresías suspendidas, que el esquema anterior no representa.',
      );
    }

    await queryRunner.query(
      `ALTER TABLE "council_members" DROP COLUMN "term_ends_on", DROP COLUMN "term_starts_on"`,
    );

    await queryRunner.query(
      `DROP TRIGGER proxy_authorizations_guard ON "proxy_authorizations"`,
    );
    await queryRunner.query(`DROP FUNCTION proxy_authorizations_guard()`);
    await queryRunner.query(`DROP TABLE "proxy_authorizations"`);
    await queryRunner.query(`DROP TYPE "public"."proxy_authorization_status"`);
    await queryRunner.query(`DROP TYPE "public"."proxy_authorization_scope"`);

    await queryRunner.query(`DROP TABLE "role_assignment_contracts"`);
    await queryRunner.query(`DROP TYPE "public"."contract_counterparty_type"`);

    await queryRunner.query(
      `DROP TRIGGER membership_roles_guard ON "membership_roles"`,
    );
    await queryRunner.query(`DROP FUNCTION membership_roles_guard()`);
    await queryRunner.query(`DROP INDEX "public"."IDX_membership_roles_role"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_membership_roles_active"`);
    await queryRunner.query(
      `ALTER TABLE "membership_roles" DROP CONSTRAINT "FK_membership_roles_revoked_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" DROP CONSTRAINT "FK_membership_roles_assigned_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" DROP CONSTRAINT "CHK_membership_roles_period"`,
    );
    await queryRunner.query(`ALTER TABLE "membership_roles"
      DROP COLUMN "updated_at", DROP COLUMN "revocation_reason",
      DROP COLUMN "revoked_by", DROP COLUMN "revoked_at",
      DROP COLUMN "assigned_by", DROP COLUMN "notes",
      DROP COLUMN "ends_on", DROP COLUMN "starts_on", DROP COLUMN "status"`);
    await queryRunner.query(`DROP TYPE "public"."role_assignment_status"`);
    await queryRunner.query(
      `ALTER TABLE "membership_roles" DROP CONSTRAINT "FK_membership_roles_role"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."membership_role_name" AS ENUM${legacy}`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ALTER COLUMN "role" TYPE "public"."membership_role_name" USING "role"::"public"."membership_role_name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "membership_roles" ADD CONSTRAINT "UQ_membership_roles_membership_role" UNIQUE ("membership_id", "role")`,
    );

    await queryRunner.query(
      `DROP TRIGGER capabilities_guard ON "capabilities"`,
    );
    await queryRunner.query(`DROP FUNCTION capabilities_guard()`);
    await queryRunner.query(`DROP TABLE "role_capabilities"`);
    await queryRunner.query(`DROP TABLE "capabilities"`);
    await queryRunner.query(`DROP TABLE "roles"`);

    // PostgreSQL no quita valores de un enum: se recrea sin SUSPENDED.
    await queryRunner.query(
      `ALTER TYPE "public"."membership_status" RENAME TO "membership_status_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."membership_status" AS ENUM('PENDING', 'ACTIVE', 'REVOKED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ALTER COLUMN "status" TYPE "public"."membership_status" USING "status"::text::"public"."membership_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "memberships" ALTER COLUMN "status" SET DEFAULT 'PENDING'`,
    );
    await queryRunner.query(`DROP TYPE "public"."membership_status_old"`);
  }
}
