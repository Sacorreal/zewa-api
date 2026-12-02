import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { todayInColombia } from '../../utils/colombia-date';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import type { ValidatedDocumentFile } from '../context-documents/document-file';
import { findTenantOwner } from '../properties/find-tenant-owner';
import { RoleAssignments } from '../role-assignments/role-assignments';
import {
  assertNotSelf,
  type TenantActor,
} from '../role-assignments/tenant-actor';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import {
  Membership,
  MembershipStatus,
} from '../users/entities/membership.entity';
import { memberDisplayName } from '../users/member-display-name';
import { MemberEnrollment } from '../users/member-enrollment';
import type { CreateProxyAuthorizationDto } from './dto/proxy-authorization.dto';
import {
  ProxyAuthorization,
  ProxyAuthorizationStatus,
} from './entities/proxy-authorization.entity';
import { ProxyAuthorizationsQueryService } from './proxy-authorizations-query.service';
import type { ProxyAuthorizationView } from './proxy-authorizations.views';

const ROLE = MembershipRoleName.Apoderado;
const ATTORNEY_NOT_FOUND =
  'La persona apoderada no está vinculada al conjunto.';
const NO_CURRENT_AUTHORIZATIONS =
  'Sin autorizaciones de apoderado vigentes en el conjunto.';

/**
 * Autorizaciones de apoderado: el documento se sube antes de la transacción
 * (y se borra si esta falla). El rol APODERADO sigue a las autorizaciones
 * vigentes de la persona: su vigencia va de la primera a la última.
 */
@Injectable()
export class ProxyAuthorizationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: ProxyAuthorizationsQueryService,
    private readonly enrollment: MemberEnrollment,
    private readonly roles: RoleAssignments,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async create(
    tenantId: string,
    dto: CreateProxyAuthorizationDto,
    document: ValidatedDocumentFile,
    actor: TenantActor,
  ): Promise<ProxyAuthorizationView> {
    assertValidity(dto.validFrom, dto.validUntil);

    const stored = await this.storage.upload({
      tenantId,
      category: 'proxy-authorizations',
      fileName: document.fileName,
      body: document.body,
      contentType: document.contentType,
      visibility: 'private',
    });
    const id = await this.storage.withUploadRollback(
      tenantId,
      [stored.key],
      () =>
        this.dataSource.transaction(async (manager) => {
          const owner = await findTenantOwner(
            manager,
            tenantId,
            dto.ownerOccupantId,
          );
          const attorney = await this.resolveAttorney(manager, tenantId, dto);
          assertNotSelf(actor, attorney.id);
          if (attorney.status === MembershipStatus.Revoked) {
            throw new ConflictException(
              'La vinculación de la persona apoderada con el conjunto está finalizada.',
            );
          }
          if (attorney.id === owner.membershipId) {
            throw new BadRequestException(
              'El propietario no puede ser su propio apoderado.',
            );
          }

          const repository = manager.getRepository(ProxyAuthorization);
          const authorization = await repository.save(
            repository.create({
              tenantId,
              attorneyMembershipId: attorney.id,
              ownerMembershipId: owner.membershipId,
              ownerName: memberDisplayName(
                owner.membership!,
                owner.membership!.user!.email,
              ),
              propertyId: owner.propertyId,
              scope: dto.scope,
              scopeDetails: dto.scopeDetails ?? null,
              documentKey: stored.key,
              documentName: document.fileName,
              validFrom: dto.validFrom,
              validUntil: dto.validUntil,
              createdById: actor.actorUserId,
            }),
          );
          await this.record(manager, actor, authorization, {
            action: AuditAction.ProxyAuthorizationGranted,
            newValues: authorizationValues(authorization),
          });
          await this.syncRole(manager, tenantId, attorney.id, actor);
          return authorization.id;
        }),
    );
    return this.queries.view(tenantId, id);
  }

  async revoke(
    tenantId: string,
    id: string,
    reason: string,
    actor: TenantActor,
  ): Promise<ProxyAuthorizationView> {
    await this.dataSource.transaction(async (manager) => {
      const authorization = await this.queries.findOrFail(
        tenantId,
        id,
        manager,
      );
      assertNotSelf(actor, authorization.attorneyMembershipId);
      if (authorization.status === ProxyAuthorizationStatus.Revoked) {
        throw new ConflictException('La autorización ya fue revocada.');
      }
      Object.assign(authorization, {
        status: ProxyAuthorizationStatus.Revoked,
        revokedAt: new Date(),
        revokedById: actor.actorUserId,
        revocationReason: reason,
      });
      await manager.getRepository(ProxyAuthorization).save(authorization);
      await this.record(manager, actor, authorization, {
        action: AuditAction.ProxyAuthorizationRevoked,
        previousValues: { status: ProxyAuthorizationStatus.Active },
        newValues: { status: authorization.status, reason },
      });
      await this.syncRole(
        manager,
        tenantId,
        authorization.attorneyMembershipId,
        actor,
      );
    });
    return this.queries.view(tenantId, id);
  }

  /**
   * El rol cubre desde la primera hasta la última autorización vigente o
   * programada; sin ninguna, se revoca. Así vence solo cuando vence el
   * último poder, sin procesos programados.
   */
  private async syncRole(
    manager: EntityManager,
    tenantId: string,
    membershipId: string,
    actor: TenantActor,
  ): Promise<void> {
    const current = await this.queries.findCurrentForAttorney(
      tenantId,
      membershipId,
      manager,
    );
    if (current.length === 0) {
      await this.roles.revokeRole(
        tenantId,
        membershipId,
        ROLE,
        NO_CURRENT_AUTHORIZATIONS,
        actor,
        manager,
      );
      return;
    }
    const startsOn = current.map(({ validFrom }) => validFrom).sort()[0];
    const endsOn = current
      .map(({ validUntil }) => validUntil)
      .sort()
      .at(-1)!;
    const assignment = await this.roles.findCurrent(
      membershipId,
      ROLE,
      manager,
    );
    if (!assignment) {
      await this.roles.grant(
        tenantId,
        { membershipId, role: ROLE, startsOn, endsOn },
        actor,
        manager,
      );
    } else if (
      assignment.startsOn !== startsOn ||
      assignment.endsOn !== endsOn
    ) {
      await this.roles.changePeriod(
        tenantId,
        assignment,
        { startsOn, endsOn },
        actor,
        manager,
      );
    }
  }

  private async resolveAttorney(
    manager: EntityManager,
    tenantId: string,
    dto: CreateProxyAuthorizationDto,
  ): Promise<Membership> {
    if (dto.attorneyMembershipId) {
      const membership = await manager
        .getRepository(Membership)
        .findOneBy({ id: dto.attorneyMembershipId, tenantId });
      if (!membership) throw new BadRequestException(ATTORNEY_NOT_FOUND);
      return membership;
    }
    const email = dto.attorneyEmail!;
    const membershipOf = await this.enrollment.enroll(
      tenantId,
      [
        {
          email,
          profile: {
            firstName: dto.attorneyFirstName ?? null,
            lastName: dto.attorneyLastName ?? null,
            documentType: dto.attorneyDocumentType ?? null,
            documentNumber: dto.attorneyDocumentNumber ?? null,
            phone: dto.attorneyPhone ?? null,
          },
        },
      ],
      manager,
    );
    return membershipOf(email);
  }

  private record(
    manager: EntityManager,
    { actorUserId, meta }: TenantActor,
    authorization: ProxyAuthorization,
    entry: {
      action: AuditAction;
      previousValues?: AuditValues;
      newValues?: AuditValues;
    },
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId: authorization.tenantId,
        entityType: AuditEntityType.ProxyAuthorization,
        entityId: authorization.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}

function assertValidity(validFrom: string, validUntil: string): void {
  if (validUntil < validFrom) {
    throw new BadRequestException(
      'La fecha de vencimiento no puede ser anterior a la de inicio.',
    );
  }
  if (validUntil < todayInColombia()) {
    throw new BadRequestException('La autorización ya está vencida.');
  }
}

const authorizationValues = (
  authorization: ProxyAuthorization,
): AuditValues => ({
  attorneyMembershipId: authorization.attorneyMembershipId,
  ownerMembershipId: authorization.ownerMembershipId,
  propertyId: authorization.propertyId,
  scope: authorization.scope,
  validFrom: authorization.validFrom,
  validUntil: authorization.validUntil,
});
