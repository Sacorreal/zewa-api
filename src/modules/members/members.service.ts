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
import { Role } from '../authorization/entities/role.entity';
import {
  isManualRole,
  managedRoleMessage,
  requiresContract,
} from '../authorization/role-catalog';
import type { ValidatedDocumentFile } from '../context-documents/document-file';
import { RoleAssignments } from '../role-assignments/role-assignments';
import {
  assertNotSelf,
  type TenantActor,
} from '../role-assignments/tenant-actor';
import {
  type MembershipRole,
  MembershipRoleName,
  RoleAssignmentStatus,
} from '../users/entities/membership-role.entity';
import { Membership } from '../users/entities/membership.entity';
import { MemberEnrollment } from '../users/member-enrollment';
import type {
  AssignRoleDto,
  ChangeMembershipStatusDto,
  LinkMemberDto,
  RoleTermsDto,
  UpdateRoleAssignmentDto,
} from './dto/member.dto';
import { RoleAssignmentContract } from './entities/role-assignment-contract.entity';
import {
  acceptsRoles,
  canChangeMembershipStatus,
} from './membership-status-rules';
import { MembersQueryService } from './members-query.service';
import type { MemberDetailView } from './members.views';

const MEMBERSHIP_ENDED =
  'La vinculación de la persona con el conjunto está finalizada; no admite roles.';
const ROLE_INACTIVE =
  'El rol está desactivado en el catálogo de ZEWA y no se puede asignar.';
const ADMINISTRATOR_MEMBERSHIP =
  'La vinculación del administrador del conjunto la gestiona ZEWA.';

/**
 * «Roles y responsabilidades» (RF-02 a RF-05): vincular personas, asignar,
 * editar y revocar roles manuales y cambiar el estado de la vinculación.
 * Todo en una transacción y auditado; el contrato se sube antes y se borra
 * si la transacción falla.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: MembersQueryService,
    private readonly enrollment: MemberEnrollment,
    private readonly roles: RoleAssignments,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async link(
    tenantId: string,
    dto: LinkMemberDto,
    document: ValidatedDocumentFile | undefined,
    actor: TenantActor,
  ): Promise<MemberDetailView> {
    const assignment = await this.withContractDocument(
      tenantId,
      dto.role,
      document,
      async (stored, manager) => {
        const membershipOf = await this.enrollment.enroll(
          tenantId,
          [
            {
              email: dto.email,
              profile: {
                firstName: dto.firstName,
                lastName: dto.lastName,
                documentType: dto.documentType ?? null,
                documentNumber: dto.documentNumber ?? null,
                phone: dto.phone ?? null,
              },
            },
          ],
          manager,
        );
        const membership = membershipOf(dto.email);
        await this.audit.record(
          {
            actorUserId: actor.actorUserId,
            tenantId,
            action: AuditAction.MemberLinked,
            entityType: AuditEntityType.Membership,
            entityId: membership.id,
            newValues: { userId: membership.userId, role: dto.role },
            meta: actor.meta,
          },
          manager,
        );
        return this.assignTo(tenantId, membership, dto, stored, actor, manager);
      },
    );
    this.roles.announceGranted(tenantId, assignment);
    return this.queries.detail(
      tenantId,
      assignment.membershipId,
      actor.membershipId,
    );
  }

  async assign(
    tenantId: string,
    membershipId: string,
    dto: AssignRoleDto,
    document: ValidatedDocumentFile | undefined,
    actor: TenantActor,
  ): Promise<MemberDetailView> {
    const assignment = await this.withContractDocument(
      tenantId,
      dto.role,
      document,
      async (stored, manager) => {
        const membership = await this.queries.findOrFail(
          tenantId,
          membershipId,
          manager,
        );
        return this.assignTo(tenantId, membership, dto, stored, actor, manager);
      },
    );
    this.roles.announceGranted(tenantId, assignment);
    return this.queries.detail(tenantId, membershipId, actor.membershipId);
  }

  async updateAssignment(
    tenantId: string,
    assignmentId: string,
    dto: UpdateRoleAssignmentDto,
    document: ValidatedDocumentFile | undefined,
    actor: TenantActor,
  ): Promise<MemberDetailView> {
    let replacedKey: string | null = null;
    const membershipId = await this.withContractDocument(
      tenantId,
      undefined,
      document,
      async (stored, manager) => {
        const assignment = await this.manualActiveAssignment(
          tenantId,
          assignmentId,
          actor,
          manager,
        );
        const startsOn = dto.startsOn ?? assignment.startsOn;
        const endsOn =
          dto.endsOn !== undefined ? dto.endsOn : assignment.endsOn;
        assertValidTerms(startsOn, endsOn);
        await this.roles.changePeriod(
          tenantId,
          assignment,
          {
            startsOn,
            endsOn,
            notes: dto.notes !== undefined ? dto.notes : assignment.notes,
          },
          actor,
          manager,
        );
        if (requiresContract(assignment.role)) {
          replacedKey = await this.saveContract(
            manager,
            tenantId,
            assignment,
            dto,
            stored,
          );
        }
        return assignment.membershipId;
      },
    );
    await this.storage.removeQuietly(tenantId, replacedKey);
    return this.queries.detail(tenantId, membershipId, actor.membershipId);
  }

  async revokeAssignment(
    tenantId: string,
    assignmentId: string,
    reason: string,
    actor: TenantActor,
  ): Promise<MemberDetailView> {
    const membershipId = await this.dataSource.transaction(async (manager) => {
      const assignment = await this.manualActiveAssignment(
        tenantId,
        assignmentId,
        actor,
        manager,
      );
      await this.roles.revoke(tenantId, assignment, reason, actor, manager);
      return assignment.membershipId;
    });
    return this.queries.detail(tenantId, membershipId, actor.membershipId);
  }

  async changeStatus(
    tenantId: string,
    membershipId: string,
    { status, reason }: ChangeMembershipStatusDto,
    actor: TenantActor,
  ): Promise<MemberDetailView> {
    await this.dataSource.transaction(async (manager) => {
      assertNotSelf(actor, membershipId);
      const membership = await this.queries.findOrFail(
        tenantId,
        membershipId,
        manager,
      );
      const roles = await this.queries.effectiveRolesOf([membershipId]);
      if (roles.get(membershipId)?.includes(MembershipRoleName.Administrador)) {
        throw new ConflictException(ADMINISTRATOR_MEMBERSHIP);
      }
      if (!canChangeMembershipStatus(membership.status, status)) {
        throw new ConflictException(
          'La vinculación no admite ese cambio de estado.',
        );
      }
      const previous = membership.status;
      await manager.getRepository(Membership).update(membershipId, { status });
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.MembershipStatusChanged,
          entityType: AuditEntityType.Membership,
          entityId: membershipId,
          previousValues: { status: previous },
          newValues: { userId: membership.userId, status, reason },
          meta: actor.meta,
        },
        manager,
      );
    });
    return this.queries.detail(tenantId, membershipId, actor.membershipId);
  }

  private async assignTo(
    tenantId: string,
    membership: Membership,
    dto: AssignRoleDto,
    stored: ContractDocument | null,
    actor: TenantActor,
    manager: EntityManager,
  ): Promise<MembershipRole> {
    assertNotSelf(actor, membership.id);
    if (!acceptsRoles(membership.status)) {
      throw new ConflictException(MEMBERSHIP_ENDED);
    }
    await assertAssignable(manager, dto.role);
    const startsOn = dto.startsOn ?? todayInColombia();
    const endsOn = dto.endsOn ?? null;
    assertValidTerms(startsOn, endsOn);

    const assignment = await this.roles.grant(
      tenantId,
      {
        membershipId: membership.id,
        role: dto.role,
        startsOn,
        endsOn,
        notes: dto.notes ?? null,
      },
      actor,
      manager,
    );
    if (requiresContract(dto.role)) {
      await this.saveContract(manager, tenantId, assignment, dto, stored);
    }
    return assignment;
  }

  /** Asignación manual y activa del conjunto, que no sea de quien opera. */
  private async manualActiveAssignment(
    tenantId: string,
    assignmentId: string,
    actor: TenantActor,
    manager: EntityManager,
  ): Promise<MembershipRole> {
    const assignment = await this.queries.findAssignmentOrFail(
      tenantId,
      assignmentId,
      manager,
    );
    assertNotSelf(actor, assignment.membershipId);
    if (!isManualRole(assignment.role)) {
      throw new ConflictException(managedRoleMessage(assignment.role));
    }
    if (assignment.status === RoleAssignmentStatus.Revoked) {
      throw new ConflictException('La asignación ya fue revocada.');
    }
    return assignment;
  }

  /**
   * Crea o actualiza el contrato de la asignación. Devuelve la key del
   * documento reemplazado, para borrarlo después del commit.
   */
  private async saveContract(
    manager: EntityManager,
    tenantId: string,
    assignment: MembershipRole,
    terms: RoleTermsDto,
    stored: ContractDocument | null,
  ): Promise<string | null> {
    const repository = manager.getRepository(RoleAssignmentContract);
    const current = await repository.findOneBy({
      membershipRoleId: assignment.id,
    });
    const counterpartyName =
      terms.counterpartyName ?? current?.counterpartyName;
    const counterpartyType =
      terms.counterpartyType ?? current?.counterpartyType;
    const subject = terms.contractSubject ?? current?.subject;
    if (!counterpartyName || !counterpartyType || !subject) {
      throw new BadRequestException(
        'Indica con quién es el contrato, si es persona o empresa, y su objeto.',
      );
    }
    await repository.save(
      repository.create({
        membershipRoleId: assignment.id,
        tenantId,
        counterpartyType,
        counterpartyName,
        counterpartyTaxId:
          terms.counterpartyTaxId !== undefined
            ? terms.counterpartyTaxId
            : (current?.counterpartyTaxId ?? null),
        subject,
        contractReference:
          terms.contractReference !== undefined
            ? terms.contractReference
            : (current?.contractReference ?? null),
        documentKey: stored?.key ?? current?.documentKey ?? null,
        documentName: stored?.name ?? current?.documentName ?? null,
      }),
    );
    return stored ? (current?.documentKey ?? null) : null;
  }

  /**
   * Sube el documento del contrato (si llega y el rol lo admite) antes de
   * la transacción y lo borra si esta falla.
   */
  private async withContractDocument<T>(
    tenantId: string,
    role: MembershipRoleName | undefined,
    document: ValidatedDocumentFile | undefined,
    work: (
      stored: ContractDocument | null,
      manager: EntityManager,
    ) => Promise<T>,
  ): Promise<T> {
    const accepted = document && (role === undefined || requiresContract(role));
    if (!accepted) {
      return this.dataSource.transaction((manager) => work(null, manager));
    }
    const stored = await this.storage.upload({
      tenantId,
      category: 'role-contracts',
      fileName: document.fileName,
      body: document.body,
      contentType: document.contentType,
      visibility: 'private',
    });
    const uploaded = { key: stored.key, name: document.fileName };
    return this.storage.withUploadRollback(tenantId, [stored.key], () =>
      this.dataSource.transaction((manager) => work(uploaded, manager)),
    );
  }
}

/** Documento del contrato ya subido al storage, con su nombre original. */
interface ContractDocument {
  key: string;
  name: string;
}

async function assertAssignable(
  manager: EntityManager,
  role: MembershipRoleName,
): Promise<void> {
  if (!isManualRole(role)) {
    throw new BadRequestException(managedRoleMessage(role));
  }
  const catalogRole = await manager
    .getRepository(Role)
    .findOneBy({ code: role });
  if (!catalogRole?.isActive) throw new ConflictException(ROLE_INACTIVE);
}

function assertValidTerms(startsOn: string, endsOn: string | null): void {
  if (endsOn === null) return;
  if (endsOn < startsOn) {
    throw new BadRequestException(
      'La fecha de fin no puede ser anterior a la de inicio.',
    );
  }
  if (endsOn < todayInColombia()) {
    throw new BadRequestException(
      'La fecha de fin no puede ser anterior a hoy; para terminar el rol, revócalo.',
    );
  }
}
