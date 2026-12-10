import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
import {
  AssemblyScopeQueryDto,
  ConfirmFineScheduleDto,
  RequestFineScheduleProposalDto,
} from './dto/fine-assessment.dto';
import { FineScheduleQueryService } from './schedule/fine-schedule-query.service';
import { FineScheduleService } from './schedule/fine-schedule.service';

/**
 * Tabla de tasación de multas del conjunto de la sesión (o de una de sus
 * asambleas, con `assemblyId`): propuestas del agente y versiones confirmadas.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.FinesView, Capability.FineScheduleManage)
@Controller('tenant/fine-schedules')
export class FineSchedulesController {
  constructor(
    private readonly schedules: FineScheduleService,
    private readonly queries: FineScheduleQueryService,
  ) {}

  /** Asambleas que pueden tener tabla propia y si la etapa de conciliación está habilitada. */
  @Get('context')
  context(@CurrentTenant() { tenantId }: TenantContext) {
    return this.queries.contextOf(tenantId);
  }

  /** Responde 202: el agente trabaja en segundo plano; consultar la propuesta para ver el resultado. */
  @Post('proposals')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireCapability(Capability.FineScheduleManage)
  propose(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { assemblyId }: RequestFineScheduleProposalDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.schedules.requestProposal(
      tenantId,
      assemblyId ?? null,
      auditActorOf(principal, meta),
    );
  }

  @Get('proposals')
  proposals(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() { assemblyId }: AssemblyScopeQueryDto,
  ) {
    return this.queries.proposalsOf(tenantId, assemblyId ?? null);
  }

  @Get('proposals/:proposalId')
  proposal(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('proposalId', ParseUUIDPipe) proposalId: string,
  ) {
    return this.queries.proposalView(tenantId, proposalId);
  }

  /** Confirma una versión nueva; las anteriores se conservan. */
  @Post()
  @RequireCapability(Capability.FineScheduleManage)
  confirm(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: ConfirmFineScheduleDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.schedules.confirm(tenantId, dto, auditActorOf(principal, meta));
  }

  /** `null` si el alcance aún no tiene tabla confirmada. */
  @Get('current')
  current(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() { assemblyId }: AssemblyScopeQueryDto,
  ) {
    return this.queries.currentView(tenantId, assemblyId ?? null);
  }

  @Get('versions')
  versions(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() { assemblyId }: AssemblyScopeQueryDto,
  ) {
    return this.queries.versions(tenantId, assemblyId ?? null);
  }

  @Get('versions/:scheduleId')
  version(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('scheduleId', ParseUUIDPipe) scheduleId: string,
  ) {
    return this.queries.version(tenantId, scheduleId);
  }
}
