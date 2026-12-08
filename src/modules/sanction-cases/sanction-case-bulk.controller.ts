import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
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
import { BulkCaseActions } from './actions/bulk-case-actions';
import { BulkCaseActionDto } from './dto/bulk-case-action.dto';

/** Cambio masivo de estados de expedientes (la capacidad depende de la acción). */
@RequireScope(AuthScope.Tenant)
@RequireCapability(
  Capability.SanctionsCouncilDecide,
  Capability.SanctionAccountingCharge,
  Capability.SanctionPaymentsManage,
)
@Controller('tenant/sanction-processes/bulk')
export class SanctionCaseBulkController {
  constructor(private readonly bulk: BulkCaseActions) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  run(
    @CurrentTenant() { tenantId, capabilities }: TenantContext,
    @Body() dto: BulkCaseActionDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.bulk.run(
      tenantId,
      capabilities,
      dto,
      auditActorOf(principal, meta),
    );
  }
}
