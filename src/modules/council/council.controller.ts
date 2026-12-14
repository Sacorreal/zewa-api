import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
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
import { CouncilMemberActivation } from './council-member-activation';
import { CouncilQueryService } from './council-query.service';
import { CouncilService } from './council.service';
import {
  AppointCouncilMemberDto,
  ChangeCouncilRoleDto,
  CouncilCandidatesQueryDto,
  ListCouncilQueryDto,
} from './dto/council-member.dto';

/** Consejo de administración del conjunto de la sesión; requiere las capacidades indicadas. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.CouncilManage)
@Controller('tenant/council')
export class CouncilController {
  constructor(
    private readonly council: CouncilService,
    private readonly queries: CouncilQueryService,
    private readonly activation: CouncilMemberActivation,
  ) {}

  @Get()
  @RequireCapability(Capability.CouncilView, Capability.CouncilManage)
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() { history }: ListCouncilQueryDto,
  ) {
    return this.queries.list(tenantId, history);
  }

  /** Activación de la cuenta de todos los consejeros en firme que aún no la tienen. */
  @Post('activations')
  @HttpCode(HttpStatus.OK)
  sendPendingActivations(
    @CurrentTenant() { tenantId }: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.activation.sendPending(tenantId, auditActorOf(principal, meta));
  }

  @Get('candidates')
  candidates(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() { propertyId }: CouncilCandidatesQueryDto,
  ) {
    return this.queries.candidates(tenantId, propertyId);
  }

  @Post()
  appoint(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: AppointCouncilMemberDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.appoint(tenantId, dto, auditActorOf(principal, meta));
  }

  @Patch(':id')
  changeRole(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { role }: ChangeCouncilRoleDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.changeRole(
      tenantId,
      id,
      role,
      auditActorOf(principal, meta),
    );
  }

  @Post(':id/resend')
  @HttpCode(HttpStatus.OK)
  resend(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.resend(tenantId, id, auditActorOf(principal, meta));
  }

  /** Envía (o reenvía) la activación de la cuenta; el enlace anterior deja de servir. */
  @Post(':id/activation')
  @HttpCode(HttpStatus.OK)
  sendActivation(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.activation.send(tenantId, id, auditActorOf(principal, meta));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.remove(tenantId, id, auditActorOf(principal, meta));
  }
}
