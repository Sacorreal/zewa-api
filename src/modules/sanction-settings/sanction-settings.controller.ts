import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { auditActorOf } from '../audit/audit-actor';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { CouncilAuthorityService } from './council-authority.service';
import {
  UpdateCouncilAuthorityDto,
  UpdateIpaFineSettingDto,
} from './dto/sanction-settings.dto';
import { IpaFineSettingsService } from './ipa-fine-settings.service';
import { SanctionScheduleService } from './sanction-schedule.service';

/** Configuración del módulo sancionatorio del conjunto de la sesión. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionsView, Capability.SanctionSettingsManage)
@Controller('tenant/sanction-settings')
export class SanctionSettingsController {
  constructor(
    private readonly schedules: SanctionScheduleService,
    private readonly ipaFines: IpaFineSettingsService,
    private readonly councilAuthority: CouncilAuthorityService,
  ) {}

  /** Cronograma (solo lectura: lo edita ZEWA). */
  @Get('schedule')
  schedule(@CurrentTenant() { tenantId }: TenantContext) {
    return this.schedules.view(tenantId);
  }

  @Get('ipa-fine')
  ipaFine(@CurrentTenant() { tenantId }: TenantContext) {
    return this.ipaFines.view(tenantId);
  }

  @Put('ipa-fine')
  @RequireCapability(Capability.SanctionSettingsManage)
  updateIpaFine(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: UpdateIpaFineSettingDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.ipaFines.update(tenantId, dto, auditActorOf(principal, meta));
  }

  /** Facultad sancionatoria del Consejo ([FUNDAMENTO COMPETENCIA CONSEJO]). */
  @Get('council-authority')
  councilAuthorityBasis(@CurrentTenant() { tenantId }: TenantContext) {
    return this.councilAuthority.view(tenantId);
  }

  @Put('council-authority')
  @RequireCapability(Capability.SanctionSettingsManage)
  updateCouncilAuthority(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { document, article, numeral }: UpdateCouncilAuthorityDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.councilAuthority.update(
      tenantId,
      { document, article, numeral: numeral ?? null },
      auditActorOf(principal, meta),
    );
  }
}
