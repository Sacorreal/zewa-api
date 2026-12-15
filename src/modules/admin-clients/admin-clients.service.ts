import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { EventBusService } from '../../shared/events';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { parseNit } from '../../utils/nit';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { auditActorOf } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import {
  InvitationsService,
  type IssuedInvitation,
} from '../invitations/invitations.service';
import {
  locationSchemeOf,
  Tenant,
  TENANT_CODE_UNIQUE,
  TENANT_TAX_ID_UNIQUE,
  TenantStatus,
} from '../tenants/entities/tenant.entity';
import {
  hasSections,
  mergeUnitLocationScheme,
  type UnitLocationScheme,
  type UnitLocationSchemeChanges,
  unitLocationSchemeError,
} from '../tenants/unit-location-scheme';
import {
  TenantDocumentsService,
  type TenantDocumentView,
  type UploadedTenantDocument,
} from '../tenants/tenant-documents.service';
import { TenantLogoStorage, type ValidatedLogo } from '../tenants/tenant-logo';
import {
  nameDocuments,
  type NamedDocument,
} from '../context-documents/document-file';
import type { ContextDocumentChanges } from '../context-documents/context-document';
import {
  TenantProfileService,
  type TenantProfileFields,
} from '../tenants/tenant-profile.service';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { MembershipStatus } from '../users/entities/membership.entity';
import type { User } from '../users/entities/user.entity';
import type {
  ImportResultView,
  UnitStructureView,
} from '../properties/properties.views';
import {
  DEFAULT_STRUCTURE_LAYOUT,
  type StructureLayout,
  structureLayoutOf,
  type StructureUnit,
} from '../properties/structure-unit';
import { PropertyStructureService } from '../properties/property-structure.service';
import { MembershipsService } from '../users/memberships.service';
import { UsersService } from '../users/users.service';
import { AdminClientsQueryService } from './admin-clients-query.service';
import type {
  ClientCreatedView,
  ClientSummaryView,
  InvitationDeliveryView,
} from './admin-clients.views';
import type { ClientFiles } from './client-files';
import type {
  ChangeClientStatusDto,
  CreateClientDto,
  UpdateClientDto,
} from './dto/client.dto';

const duplicateTaxIdError = (taxId?: string) =>
  new ConflictException(
    `Ya existe un cliente registrado con ${taxId ? `el NIT ${taxId}` : 'ese NIT'}.`,
  );

const LEVELS_LOCKED =
  'El conjunto ya tiene unidades registradas: no se puede agregar ni quitar la agrupación. Solo se pueden cambiar los nombres.';

/** Esquema resultante de aplicar los cambios del DTO; 400 si los nombres chocan. */
function resolveScheme(
  base: UnitLocationScheme,
  changes: UnitLocationSchemeChanges,
): UnitLocationScheme {
  const scheme = mergeUnitLocationScheme(base, changes);
  const error = unitLocationSchemeError(scheme);
  if (error) throw new BadRequestException(error);
  return scheme;
}

type StructureLayoutChanges = UnitLocationSchemeChanges & {
  parkingsPerUnit?: number;
};

/** Esquema y parqueaderos por unidad resultantes del DTO. */
const resolveLayout = (
  base: StructureLayout,
  changes: StructureLayoutChanges,
): StructureLayout => ({
  scheme: resolveScheme(base.scheme, changes),
  parkingsPerUnit: changes.parkingsPerUnit ?? base.parkingsPerUnit,
});

const duplicateCodeError = (code?: string) =>
  new ConflictException(
    `Ya existe un cliente con ${code ? `la sigla ${code}` : 'esa sigla'}.`,
  );

interface CreatedClient {
  tenant: Tenant;
  administrator: User;
  issued: IssuedInvitation;
}

/**
 * Operaciones del SUPERADMIN sobre clientes. Cada cambio se persiste junto
 * con su auditoría en una misma transacción; el correo sale tras el commit.
 */
@Injectable()
export class AdminClientsService {
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
    private readonly invitations: InvitationsService,
    private readonly audit: AuditService,
    private readonly logos: TenantLogoStorage,
    private readonly documents: TenantDocumentsService,
    private readonly profiles: TenantProfileService,
    private readonly queries: AdminClientsQueryService,
    private readonly eventBus: EventBusService,
    private readonly structure: PropertyStructureService,
  ) {}

  /**
   * Los archivos (logo y documentos de contexto) se suben antes de la
   * transacción y se borran si algo falla, incluida la subida de cualquiera.
   */
  async create(
    dto: CreateClientDto,
    files: ClientFiles,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<ClientCreatedView> {
    const documents = nameDocuments(dto.documentNames, files.documents);
    const layout = resolveLayout(DEFAULT_STRUCTURE_LAYOUT, dto);
    const units = files.structure
      ? this.structure.parse(files.structure, layout)
      : [];
    const taxId = this.normalizeTaxId(dto.taxId);
    await this.assertTaxIdAvailable(taxId);
    if (dto.code) await this.assertCodeAvailable(dto.code);

    const tenantId = randomUUID();
    const logoKey = files.logo
      ? await this.logos.upload(tenantId, files.logo)
      : null;

    const created = await this.translateUniqueConflicts(() =>
      this.logos.withUploadRollback(tenantId, logoKey, async () => {
        const uploaded = await this.documents.uploadAll(tenantId, documents);
        return this.documents.withUploadRollback(tenantId, uploaded, () =>
          this.dataSource.transaction((manager) =>
            this.persistNewClient(
              {
                tenantId,
                name: dto.name,
                taxId,
                code: dto.code ?? null,
                layout,
                logoKey,
                documents: uploaded,
                units,
                email: dto.administratorEmail,
              },
              actor,
              meta,
              manager,
            ),
          ),
        );
      }),
    );

    return this.announceCreation(created, actor);
  }

  /** Plantilla para un esquema aún no guardado (formulario de creación). */
  structureTemplate(changes: StructureLayoutChanges): Buffer {
    return this.structure.template(
      resolveLayout(DEFAULT_STRUCTURE_LAYOUT, changes),
    );
  }

  async clientStructureTemplate(id: string): Promise<Buffer> {
    const tenant = await this.queries.findTenantOrFail(id);
    return this.structure.template(structureLayoutOf(tenant));
  }

  async structureOf(id: string): Promise<UnitStructureView> {
    const tenant = await this.queries.findTenantOrFail(id);
    return this.structure.structureOf(tenant.id);
  }

  /** Agrega unidades a la estructura del conjunto y completa los datos de las existentes. */
  async importStructure(
    id: string,
    content: Buffer,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<ImportResultView> {
    const tenant = await this.queries.findTenantOrFail(id);
    return this.structure.importCsv(
      tenant.id,
      content,
      auditActorOf(actor, meta),
    );
  }

  async removeUnit(
    id: string,
    propertyId: string,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<void> {
    const tenant = await this.queries.findTenantOrFail(id);
    await this.structure.remove(
      tenant.id,
      propertyId,
      auditActorOf(actor, meta),
    );
  }

  async addDocument(
    id: string,
    document: NamedDocument,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<TenantDocumentView> {
    const tenant = await this.queries.findTenantOrFail(id);
    return this.documents.add(tenant.id, document, auditActorOf(actor, meta));
  }

  async listDocuments(id: string): Promise<TenantDocumentView[]> {
    const tenant = await this.queries.findTenantOrFail(id);
    return this.documents.listViews(tenant.id);
  }

  async updateDocument(
    id: string,
    documentId: string,
    changes: ContextDocumentChanges,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<TenantDocumentView> {
    const tenant = await this.queries.findTenantOrFail(id);
    return this.documents.update(
      tenant.id,
      documentId,
      changes,
      auditActorOf(actor, meta),
    );
  }

  async removeDocument(
    id: string,
    documentId: string,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<void> {
    const tenant = await this.queries.findTenantOrFail(id);
    await this.documents.remove(
      tenant.id,
      documentId,
      auditActorOf(actor, meta),
    );
  }

  async update(
    id: string,
    dto: UpdateClientDto,
    logo: ValidatedLogo | undefined,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<ClientSummaryView> {
    const tenant = await this.queries.findTenantOrFail(id);
    const fields: Partial<TenantProfileFields> = { name: dto.name };
    if (dto.taxId !== undefined) {
      const taxId = this.normalizeTaxId(dto.taxId);
      if (taxId !== tenant.taxId) {
        await this.assertTaxIdAvailable(taxId);
        fields.taxId = taxId;
      }
    }
    if (dto.code !== undefined && dto.code !== tenant.code) {
      await this.assertCodeAvailable(dto.code);
      fields.code = dto.code;
    }
    const scheme = await this.nextScheme(tenant, dto);
    fields.unitSectionLabel = scheme.sectionLabel;
    fields.unitLabel = scheme.unitLabel;
    if (dto.parkingsPerUnit !== undefined) {
      await this.assertParkingsFit(tenant.id, dto.parkingsPerUnit);
      fields.parkingsPerUnit = dto.parkingsPerUnit;
    }

    await this.translateUniqueConflicts(() =>
      this.profiles.update(
        tenant,
        { fields, logo, removeLogo: dto.removeLogo },
        { actorUserId: actor.userId, action: AuditAction.ClientUpdated, meta },
      ),
    );
    return this.queries.summaryOf(await this.queries.findTenantOrFail(id));
  }

  /**
   * Suspender bloquea la operación del tenant (los guards validan su estado en
   * cada petición). Reactivar restaura el estado previo sin tocar datos.
   */
  async changeStatus(
    id: string,
    { status }: ChangeClientStatusDto,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<ClientSummaryView> {
    const tenant = await this.queries.findTenantOrFail(id);
    const suspending = status === TenantStatus.Suspended;

    if (suspending && tenant.status === TenantStatus.Suspended) {
      throw new ConflictException('El cliente ya está suspendido.');
    }
    if (!suspending && tenant.status !== TenantStatus.Suspended) {
      throw new ConflictException(
        'Solo se puede reactivar un cliente suspendido.',
      );
    }

    const nextStatus = suspending
      ? TenantStatus.Suspended
      : tenant.activatedAt
        ? TenantStatus.Active
        : TenantStatus.PendingActivation;

    await this.dataSource.transaction(async (manager) => {
      await manager
        .getRepository(Tenant)
        .update(tenant.id, { status: nextStatus });
      await this.audit.record(
        {
          actorUserId: actor.userId,
          tenantId: tenant.id,
          action: suspending
            ? AuditAction.ClientSuspended
            : AuditAction.ClientReactivated,
          entityType: AuditEntityType.Tenant,
          entityId: tenant.id,
          previousValues: { status: tenant.status },
          newValues: { status: nextStatus },
          meta,
        },
        manager,
      );
    });

    return this.queries.summaryOf({ ...tenant, status: nextStatus });
  }

  /** Revoca la invitación vigente y envía una nueva (operación independiente). */
  async resendInvitation(
    id: string,
    actor: AuthPrincipal,
    meta: RequestMeta,
  ): Promise<InvitationDeliveryView> {
    const tenant = await this.queries.findTenantOrFail(id);
    if (tenant.status === TenantStatus.Suspended) {
      throw new ConflictException(
        'Reactiva el cliente antes de reenviar la invitación.',
      );
    }

    const [administrator] = await this.memberships.findByTenantAndRole(
      tenant.id,
      MembershipRoleName.Administrador,
    );
    if (!administrator?.user) {
      throw new ConflictException(
        'El cliente no tiene un administrador asignado.',
      );
    }
    if (administrator.status !== MembershipStatus.Pending) {
      throw new ConflictException('El administrador ya activó su cuenta.');
    }

    const issued = await this.dataSource.transaction(async (manager) => {
      await this.invitations.revokePending(administrator.id, manager);
      const invitation = await this.invitations.issue(
        { userId: administrator.userId, membershipId: administrator.id },
        manager,
      );
      await this.audit.record(
        {
          actorUserId: actor.userId,
          tenantId: tenant.id,
          action: AuditAction.InvitationResent,
          entityType: AuditEntityType.Invitation,
          entityId: invitation.invitation.id,
          newValues: { email: administrator.user?.email },
          meta,
        },
        manager,
      );
      return invitation;
    });

    return this.deliver(issued, tenant, administrator.user.email);
  }

  private async persistNewClient(
    params: {
      tenantId: string;
      name: string;
      taxId: string;
      code: string | null;
      layout: StructureLayout;
      logoKey: string | null;
      documents: UploadedTenantDocument[];
      units: StructureUnit[];
      email: string;
    },
    actor: AuthPrincipal,
    meta: RequestMeta,
    manager: EntityManager,
  ): Promise<CreatedClient> {
    const tenantRepository = manager.getRepository(Tenant);
    const tenant = await tenantRepository.save(
      tenantRepository.create({
        id: params.tenantId,
        name: params.name,
        taxId: params.taxId,
        code: params.code,
        unitSectionLabel: params.layout.scheme.sectionLabel,
        unitLabel: params.layout.scheme.unitLabel,
        parkingsPerUnit: params.layout.parkingsPerUnit,
        logoKey: params.logoKey,
        status: TenantStatus.PendingActivation,
        createdById: actor.userId,
      }),
    );

    await this.documents.registerAll(
      params.tenantId,
      params.documents,
      actor.userId,
      manager,
    );

    if (params.units.length > 0) {
      await this.structure.register(
        tenant.id,
        params.units,
        auditActorOf(actor, meta),
        manager,
      );
    }

    const administrator = await this.users.findOrCreatePending(
      params.email,
      manager,
    );
    if (administrator.platformRole) {
      throw new ConflictException(
        'El correo pertenece a un superadministrador; usa otro correo para el administrador del conjunto.',
      );
    }

    const membership = await this.memberships.create(
      {
        userId: administrator.id,
        tenantId: tenant.id,
        role: MembershipRoleName.Administrador,
      },
      manager,
    );
    const issued = await this.invitations.issue(
      { userId: administrator.id, membershipId: membership.id },
      manager,
    );

    await this.audit.record(
      {
        actorUserId: actor.userId,
        tenantId: tenant.id,
        action: AuditAction.ClientCreated,
        entityType: AuditEntityType.Tenant,
        entityId: tenant.id,
        newValues: {
          name: tenant.name,
          taxId: tenant.taxId,
          code: tenant.code,
          unitSectionLabel: tenant.unitSectionLabel,
          unitLabel: tenant.unitLabel,
          parkingsPerUnit: tenant.parkingsPerUnit,
          administratorEmail: administrator.email,
          status: tenant.status,
          hasLogo: tenant.logoKey !== null,
          documents: params.documents.map(({ name }) => name),
          units: params.units.length,
        },
        meta,
      },
      manager,
    );

    return { tenant, administrator, issued };
  }

  private async announceCreation(
    { tenant, administrator, issued }: CreatedClient,
    actor: AuthPrincipal,
  ): Promise<ClientCreatedView> {
    this.eventBus.emit('client.created', {
      tenantId: tenant.id,
      clientName: tenant.name,
      adminEmail: administrator.email,
      createdByUserId: actor.userId,
      occurredAt: new Date(),
    });

    const invitation = await this.deliver(issued, tenant, administrator.email);
    const client = await this.queries.summaryOf(tenant);
    return { client, invitation };
  }

  private async deliver(
    issued: IssuedInvitation,
    tenant: Tenant,
    email: string,
  ): Promise<InvitationDeliveryView> {
    const deliveryStatus = await this.invitations.dispatch({
      ...issued,
      tenantId: tenant.id,
      clientName: tenant.name,
      email,
    });
    return { email, deliveryStatus, expiresAt: issued.invitation.expiresAt };
  }

  /** Una carrera por el mismo NIT o sigla la resuelve la restricción UNIQUE: se responde 409. */
  private async translateUniqueConflicts<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (isUniqueViolation(error, TENANT_TAX_ID_UNIQUE)) {
        throw duplicateTaxIdError();
      }
      if (isUniqueViolation(error, TENANT_CODE_UNIQUE)) {
        throw duplicateCodeError();
      }
      throw error;
    }
  }

  /**
   * Los nombres se pueden cambiar siempre; agregar o quitar la agrupación
   * solo mientras el conjunto no tenga unidades, para que no convivan
   * unidades con y sin agrupación.
   */
  private async nextScheme(
    tenant: Tenant,
    changes: UnitLocationSchemeChanges,
  ): Promise<UnitLocationScheme> {
    const current = locationSchemeOf(tenant);
    const next = resolveScheme(current, changes);
    if (
      hasSections(next) !== hasSections(current) &&
      (await this.structure.hasUnits(tenant.id))
    ) {
      throw new ConflictException(LEVELS_LOCKED);
    }
    return next;
  }

  /** Bajar el máximo no puede dejar parqueaderos registrados fuera de las columnas del CSV. */
  private async assertParkingsFit(
    tenantId: string,
    parkingsPerUnit: number,
  ): Promise<void> {
    const highest = await this.structure.highestParkingPosition(tenantId);
    if (parkingsPerUnit < highest) {
      throw new ConflictException(
        `Hay unidades con ${highest} parqueaderos registrados; el máximo por unidad no puede ser menor.`,
      );
    }
  }

  private normalizeTaxId(raw: string): string {
    const nit = parseNit(raw);
    if (!nit.valid) throw new BadRequestException(nit.reason);
    return nit.normalized;
  }

  /** Validación amigable; la restricción UNIQUE cubre las carreras concurrentes. */
  private async assertTaxIdAvailable(taxId: string): Promise<void> {
    if (await this.tenants.existsBy({ taxId })) {
      throw duplicateTaxIdError(taxId);
    }
  }

  private async assertCodeAvailable(code: string): Promise<void> {
    if (await this.tenants.existsBy({ code })) {
      throw duplicateCodeError(code);
    }
  }
}
