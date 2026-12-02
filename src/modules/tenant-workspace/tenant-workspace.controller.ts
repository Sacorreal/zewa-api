import { Body, Controller, Get, Patch, UploadedFile } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { AuditAction } from '../audit/audit-action';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { locationSchemeOf, Tenant } from '../tenants/entities/tenant.entity';
import {
  LogoFilePipe,
  LogoUpload,
  TenantLogoStorage,
  type ValidatedLogo,
} from '../tenants/tenant-logo';
import { TenantProfileService } from '../tenants/tenant-profile.service';
import { UpdateTenantProfileDto } from './dto/tenant-profile.dto';

/**
 * Punto de entrada operativo de un conjunto. Ilustra el patrón que deben
 * seguir los módulos operativos: el tenant sale de `@CurrentTenant()`
 * (membresía validada en cada petición), nunca de parámetros del cliente.
 */
@RequireScope(AuthScope.Tenant)
@Controller('tenant')
export class TenantWorkspaceController {
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly logos: TenantLogoStorage,
    private readonly profiles: TenantProfileService,
  ) {}

  @Get('current')
  async current(@CurrentTenant() context: TenantContext) {
    const tenant = await this.findTenant(context);
    return {
      id: tenant.id,
      name: tenant.name,
      taxId: tenant.taxId,
      code: tenant.code,
      locationScheme: locationSchemeOf(tenant),
      status: tenant.status,
      logoUrl: await this.logos.urlFor(tenant.id, tenant.logoKey),
      roles: context.roles,
      capabilities: context.capabilities,
    };
  }

  @Get('profile')
  @RequireCapability(
    Capability.TenantProfileView,
    Capability.TenantProfileManage,
  )
  async profile(@CurrentTenant() context: TenantContext) {
    return this.profileView(await this.findTenant(context));
  }

  @Patch('profile')
  @RequireCapability(Capability.TenantProfileManage)
  @LogoUpload()
  async updateProfile(
    @CurrentTenant() context: TenantContext,
    @Body() dto: UpdateTenantProfileDto,
    @UploadedFile(LogoFilePipe) logo: ValidatedLogo | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    const { removeLogo, ...fields } = dto;
    const updated = await this.profiles.update(
      await this.findTenant(context),
      { fields, logo, removeLogo },
      {
        actorUserId: principal.userId,
        action: AuditAction.TenantProfileUpdated,
        meta,
      },
    );
    return this.profileView(updated);
  }

  private findTenant({ tenantId }: TenantContext): Promise<Tenant> {
    return this.tenants.findOneByOrFail({ id: tenantId });
  }

  private async profileView(tenant: Tenant) {
    return {
      id: tenant.id,
      name: tenant.name,
      taxId: tenant.taxId,
      code: tenant.code,
      locationScheme: locationSchemeOf(tenant),
      address: tenant.address,
      city: tenant.city,
      phone: tenant.phone,
      contactEmail: tenant.contactEmail,
      logoUrl: await this.logos.urlFor(tenant.id, tenant.logoKey),
    };
  }
}
