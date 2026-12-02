import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { auditActorOf } from '../audit/audit-actor';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { CouncilSettingsService } from './council-settings.service';
import { UpdateCouncilSettingsDto } from './dto/council-settings.dto';

/** Configuración del consejo de administración del conjunto de la sesión. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.CouncilManage)
@Controller('tenant/council/settings')
export class CouncilSettingsController {
  constructor(private readonly settings: CouncilSettingsService) {}

  @Get()
  @RequireCapability(Capability.CouncilView, Capability.CouncilManage)
  get(@CurrentTenant() { tenantId }: TenantContext) {
    return this.settings.get(tenantId);
  }

  @Put()
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: UpdateCouncilSettingsDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.settings.update(tenantId, dto, auditActorOf(principal, meta));
  }
}
