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
import { CouncilMinutesNumbering } from './council-minutes-numbering';
import { ConfigureCouncilMinutesNumberingDto } from './dto/configure-council-minutes-numbering.dto';

/**
 * Sesiones del Consejo del conjunto de la sesión. Gestionarlas es solo del
 * Consejo; el administrador consulta. Las rutas fijas van antes de `:id`.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.CouncilSessionsManage)
@Controller('tenant/council-sessions')
export class CouncilSessionsController {
  constructor(private readonly numbering: CouncilMinutesNumbering) {}

  @Get('numbering')
  @RequireCapability(
    Capability.CouncilSessionsView,
    Capability.CouncilSessionsManage,
  )
  numberingOverview(@CurrentTenant() { tenantId }: TenantContext) {
    return this.numbering.overview(tenantId);
  }

  @Put('numbering')
  configureNumbering(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { nextNumber }: ConfigureCouncilMinutesNumberingDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.numbering.configure(
      tenantId,
      nextNumber,
      auditActorOf(principal, meta),
    );
  }
}
