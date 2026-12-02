import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { isUniqueViolation } from '../../shared/database/postgres-errors';
import { containsPattern } from '../../utils/like';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import {
  Capability,
  CAPABILITY_KEY_UNIQUE,
} from '../authorization/entities/capability.entity';
import { RoleCapability } from '../authorization/entities/role-capability.entity';
import { Role } from '../authorization/entities/role.entity';
import { ROLE_POLICIES } from '../authorization/role-catalog';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import {
  effectiveAssignmentSql,
  effectiveOnParams,
} from '../users/role-assignment-rules';
import type {
  CapabilityView,
  RoleDetailView,
  RoleView,
} from './authorization-catalog.views';
import type {
  CapabilityQueryDto,
  CreateCapabilityDto,
  UpdateCapabilityDto,
  UpdateRoleDto,
} from './dto/authorization-catalog.dto';

const ROLE_NOT_FOUND = 'El rol no existe en el catálogo.';
const CAPABILITY_NOT_FOUND = 'La capacidad no existe en el catálogo.';
const DUPLICATED_KEY = 'Ya existe una capacidad con esa clave.';

/**
 * Catálogo global de roles y capacidades, solo para el SUPERADMIN. Los
 * cambios aplican de inmediato en todos los conjuntos (los permisos se
 * recalculan en cada petición) y quedan auditados con `tenant_id` nulo.
 */
@Injectable()
export class AuthorizationCatalogService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async listRoles(): Promise<RoleView[]> {
    const roles = await this.dataSource
      .getRepository(Role)
      .find({ order: { sortOrder: 'ASC' } });
    const [capabilityCounts, assignmentCounts] = await Promise.all([
      this.capabilityCounts(),
      this.activeAssignmentCounts(),
    ]);
    return roles.map((role) =>
      toRoleView(
        role,
        capabilityCounts.get(role.code) ?? 0,
        assignmentCounts.get(role.code) ?? 0,
      ),
    );
  }

  async role(code: string): Promise<RoleDetailView> {
    const role = await this.findRole(this.dataSource.manager, code);
    const grants = await this.dataSource
      .getRepository(RoleCapability)
      .findBy({ roleCode: role.code });
    const assignmentCounts = await this.activeAssignmentCounts();
    return {
      ...toRoleView(role, grants.length, assignmentCounts.get(role.code) ?? 0),
      capabilityIds: grants.map(({ capabilityId }) => capabilityId),
    };
  }

  async updateRole(
    code: string,
    dto: UpdateRoleDto,
    actor: AuditActor,
  ): Promise<RoleDetailView> {
    await this.dataSource.transaction(async (manager) => {
      const role = await this.findRole(manager, code);
      if (
        dto.isActive === false &&
        role.code === MembershipRoleName.Administrador
      ) {
        throw new ConflictException(
          'El rol de administrador no se puede desactivar: dejaría a los conjuntos sin quien los gestione.',
        );
      }
      const previous = roleValues(role);
      Object.assign(role, dto);
      await manager.getRepository(Role).save(role);
      await this.record(manager, actor, {
        action: AuditAction.RoleUpdated,
        entityType: AuditEntityType.Role,
        entityId: role.code,
        previousValues: previous,
        newValues: roleValues(role),
      });
    });
    return this.role(code);
  }

  /** Reemplaza las capacidades del rol; audita las agregadas y las retiradas. */
  async setRoleCapabilities(
    code: string,
    capabilityIds: readonly string[],
    actor: AuditActor,
  ): Promise<RoleDetailView> {
    const wanted = [...new Set(capabilityIds)];
    await this.dataSource.transaction(async (manager) => {
      const role = await this.findRole(manager, code);
      const capabilities = wanted.length
        ? await manager.getRepository(Capability).findBy({ id: In(wanted) })
        : [];
      if (capabilities.length !== wanted.length) {
        throw new BadRequestException(
          'Alguna de las capacidades elegidas no existe en el catálogo.',
        );
      }
      const grants = manager.getRepository(RoleCapability);
      const current = await grants.find({
        where: { roleCode: role.code },
        relations: { capability: true },
      });
      const currentIds = new Set(
        current.map(({ capabilityId }) => capabilityId),
      );
      const added = capabilities.filter(({ id }) => !currentIds.has(id));
      const removed = current.filter(
        ({ capabilityId }) => !wanted.includes(capabilityId),
      );
      if (added.length === 0 && removed.length === 0) return;

      if (removed.length) {
        await grants.delete({
          roleCode: role.code,
          capabilityId: In(removed.map(({ capabilityId }) => capabilityId)),
        });
      }
      if (added.length) {
        await grants.insert(
          added.map(({ id }) => ({ roleCode: role.code, capabilityId: id })),
        );
      }
      await this.record(manager, actor, {
        action: AuditAction.RoleCapabilitiesChanged,
        entityType: AuditEntityType.Role,
        entityId: role.code,
        newValues: {
          added: added.map(({ key }) => key).sort(),
          removed: removed.map(({ capability }) => capability!.key).sort(),
        },
      });
    });
    return this.role(code);
  }

  async listCapabilities(query: CapabilityQueryDto): Promise<CapabilityView[]> {
    const builder = this.dataSource
      .getRepository(Capability)
      .createQueryBuilder('capability')
      .orderBy('capability.domain', 'ASC')
      .addOrderBy('capability.key', 'ASC');
    if (query.search) {
      builder.andWhere(
        '(capability.key ILIKE :search OR capability.name ILIKE :search)',
        { search: containsPattern(query.search) },
      );
    }
    if (query.domain) {
      builder.andWhere('capability.domain = :domain', { domain: query.domain });
    }
    const capabilities = await builder.getMany();
    const rolesOf = await this.rolesByCapability(
      capabilities.map(({ id }) => id),
    );
    return capabilities.map((capability) =>
      toCapabilityView(capability, rolesOf.get(capability.id) ?? []),
    );
  }

  async createCapability(
    dto: CreateCapabilityDto,
    actor: AuditActor,
  ): Promise<CapabilityView> {
    const capability = await this.translateDuplicate(() =>
      this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(Capability);
        const created = await repository.save(
          repository.create({ ...dto, description: dto.description ?? '' }),
        );
        await this.record(manager, actor, {
          action: AuditAction.CapabilityCreated,
          entityType: AuditEntityType.Capability,
          entityId: created.id,
          newValues: capabilityValues(created),
        });
        return created;
      }),
    );
    return toCapabilityView(capability, []);
  }

  async updateCapability(
    id: string,
    dto: UpdateCapabilityDto,
    actor: AuditActor,
  ): Promise<CapabilityView> {
    await this.translateDuplicate(() =>
      this.dataSource.transaction(async (manager) => {
        const capability = await this.findCapability(manager, id);
        if (capability.isSystem && dto.key && dto.key !== capability.key) {
          throw new ConflictException(
            'La clave de una capacidad usada por ZEWA no se puede cambiar.',
          );
        }
        const previous = capabilityValues(capability);
        Object.assign(capability, dto);
        await manager.getRepository(Capability).save(capability);
        await this.record(manager, actor, {
          action: AuditAction.CapabilityUpdated,
          entityType: AuditEntityType.Capability,
          entityId: capability.id,
          previousValues: previous,
          newValues: capabilityValues(capability),
        });
      }),
    );
    return this.capability(id);
  }

  private async capability(id: string): Promise<CapabilityView> {
    const capability = await this.dataSource
      .getRepository(Capability)
      .findOneBy({ id });
    if (!capability) throw new NotFoundException(CAPABILITY_NOT_FOUND);
    const roles = await this.rolesByCapability([id]);
    return toCapabilityView(capability, roles.get(id) ?? []);
  }

  /** Solo las personalizadas; sus vínculos con roles se borran con ella. */
  async removeCapability(id: string, actor: AuditActor): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const capability = await this.findCapability(manager, id);
      if (capability.isSystem) {
        throw new ConflictException(
          'Las capacidades usadas por ZEWA no se pueden eliminar.',
        );
      }
      const roles = await this.rolesByCapability([id], manager);
      await manager.getRepository(Capability).delete(id);
      await this.record(manager, actor, {
        action: AuditAction.CapabilityDeleted,
        entityType: AuditEntityType.Capability,
        entityId: id,
        previousValues: {
          ...capabilityValues(capability),
          roles: roles.get(id) ?? [],
        },
      });
    });
  }

  private async findRole(manager: EntityManager, code: string): Promise<Role> {
    const role = await manager.getRepository(Role).findOneBy({
      code: code as MembershipRoleName,
    });
    if (!role) throw new NotFoundException(ROLE_NOT_FOUND);
    return role;
  }

  private async findCapability(
    manager: EntityManager,
    id: string,
  ): Promise<Capability> {
    const capability = await manager
      .getRepository(Capability)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!capability) throw new NotFoundException(CAPABILITY_NOT_FOUND);
    return capability;
  }

  private async capabilityCounts(): Promise<Map<string, number>> {
    const rows: { code: string; count: number }[] = await this.dataSource
      .createQueryBuilder()
      .select('rc.role_code', 'code')
      .addSelect('COUNT(*)::int', 'count')
      .from('role_capabilities', 'rc')
      .groupBy('rc.role_code')
      .getRawMany();
    return new Map(rows.map(({ code, count }) => [code, count]));
  }

  private async activeAssignmentCounts(): Promise<Map<string, number>> {
    const rows: { code: string; count: number }[] = await this.dataSource
      .createQueryBuilder()
      .select('mr.role', 'code')
      .addSelect('COUNT(*)::int', 'count')
      .from('membership_roles', 'mr')
      .where(effectiveAssignmentSql('mr'), effectiveOnParams())
      .groupBy('mr.role')
      .getRawMany();
    return new Map(rows.map(({ code, count }) => [code, count]));
  }

  private async rolesByCapability(
    capabilityIds: readonly string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Map<string, MembershipRoleName[]>> {
    if (capabilityIds.length === 0) return new Map();
    const grants = await manager.getRepository(RoleCapability).find({
      where: { capabilityId: In([...capabilityIds]) },
      relations: { role: true },
      order: { role: { sortOrder: 'ASC' } },
    });
    const result = new Map<string, MembershipRoleName[]>();
    for (const { capabilityId, roleCode } of grants) {
      result.set(capabilityId, [...(result.get(capabilityId) ?? []), roleCode]);
    }
    return result;
  }

  private async translateDuplicate<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error, CAPABILITY_KEY_UNIQUE)) {
        throw new ConflictException(DUPLICATED_KEY);
      }
      throw error;
    }
  }

  private record(
    manager: EntityManager,
    { actorUserId, meta }: AuditActor,
    entry: {
      action: AuditAction;
      entityType: AuditEntityType;
      entityId: string;
      previousValues?: AuditValues;
      newValues?: AuditValues;
    },
  ): Promise<void> {
    return this.audit.record(
      { actorUserId, tenantId: null, meta, ...entry },
      manager,
    );
  }
}

function toRoleView(
  role: Role,
  capabilityCount: number,
  activeAssignments: number,
): RoleView {
  const policy = ROLE_POLICIES[role.code];
  return {
    code: role.code,
    name: role.name,
    description: role.description,
    isActive: role.isActive,
    isSystem: role.isSystem,
    complement: policy.complement,
    managedBy: policy.manager,
    capabilityCount,
    activeAssignments,
    updatedAt: role.updatedAt,
  };
}

function toCapabilityView(
  capability: Capability,
  roles: MembershipRoleName[],
): CapabilityView {
  return {
    id: capability.id,
    key: capability.key,
    domain: capability.domain,
    name: capability.name,
    description: capability.description,
    isSystem: capability.isSystem,
    roles,
    createdAt: capability.createdAt,
    updatedAt: capability.updatedAt,
  };
}

const roleValues = ({ name, description, isActive }: Role): AuditValues => ({
  name,
  description,
  isActive,
});

const capabilityValues = ({
  key,
  domain,
  name,
  description,
}: Capability): AuditValues => ({ key, domain, name, description });
