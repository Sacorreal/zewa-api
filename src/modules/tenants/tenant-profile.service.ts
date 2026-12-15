import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { AuditValues } from '../audit/entities/audit-log.entity';
import { Tenant } from './entities/tenant.entity';
import { TenantLogoStorage, type ValidatedLogo } from './tenant-logo';

/** Datos del conjunto que se editan desde el panel global o desde su perfil. */
export type TenantProfileFields = Pick<
  Tenant,
  | 'name'
  | 'taxId'
  | 'code'
  | 'address'
  | 'city'
  | 'phone'
  | 'contactEmail'
  | 'unitSectionLabel'
  | 'unitLabel'
  | 'parkingsPerUnit'
>;

export interface TenantProfileUpdate {
  fields: Partial<TenantProfileFields>;
  logo?: ValidatedLogo;
  removeLogo?: boolean;
}

export interface TenantChangeContext extends AuditActor {
  action: AuditAction;
}

type TenantChanges = Partial<TenantProfileFields & Pick<Tenant, 'logoKey'>>;

/**
 * Edición de los datos del conjunto. Persiste solo lo que cambia junto con su
 * auditoría; el logo nuevo se sube antes y se borra si la transacción falla,
 * y el anterior se elimina tras el commit.
 */
@Injectable()
export class TenantProfileService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly logos: TenantLogoStorage,
  ) {}

  async update(
    tenant: Tenant,
    { fields, logo, removeLogo }: TenantProfileUpdate,
    context: TenantChangeContext,
  ): Promise<Tenant> {
    const changes: TenantChanges = changedFields(tenant, fields);
    if (logo) {
      changes.logoKey = await this.logos.upload(tenant.id, logo);
    } else if (removeLogo && tenant.logoKey) {
      changes.logoKey = null;
    }
    if (Object.keys(changes).length === 0) return tenant;

    const uploadedKey = logo ? (changes.logoKey ?? null) : null;
    await this.logos.withUploadRollback(tenant.id, uploadedKey, () =>
      this.dataSource.transaction(async (manager) => {
        await manager.getRepository(Tenant).update(tenant.id, changes);
        await this.audit.record(
          {
            actorUserId: context.actorUserId,
            tenantId: tenant.id,
            action: context.action,
            entityType: AuditEntityType.Tenant,
            entityId: tenant.id,
            previousValues: auditableValues(tenant, changes),
            newValues: auditableValues(changes, changes),
            meta: context.meta,
          },
          manager,
        );
      }),
    );

    if ('logoKey' in changes) {
      await this.logos.removeQuietly(tenant.id, tenant.logoKey);
    }
    return { ...tenant, ...changes };
  }
}

function changedFields(
  tenant: Tenant,
  fields: Partial<TenantProfileFields>,
): TenantChanges {
  const changes: TenantChanges = {};
  for (const key of Object.keys(fields) as (keyof TenantProfileFields)[]) {
    const value = fields[key];
    if (value !== undefined && value !== tenant[key]) {
      Object.assign(changes, { [key]: value });
    }
  }
  return changes;
}

/** La key del logo no se audita: basta con saber si hay logo. */
function auditableValues(
  source: TenantChanges,
  changes: TenantChanges,
): AuditValues {
  const values: AuditValues = {};
  for (const key of Object.keys(changes) as (keyof TenantChanges)[]) {
    if (key === 'logoKey') values.hasLogo = Boolean(source.logoKey);
    else values[key] = source[key];
  }
  return values;
}
