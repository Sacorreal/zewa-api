import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { DefenseAnalysisQueryService } from './defense-analysis-query.service';
import { DefenseAnalysisService } from './defense-analysis.service';
import {
  StartDefenseAnalysisDto,
  ReviseDefenseCommentDto,
} from './dto/defense-analysis.dto';

/**
 * Análisis de descargos de un proceso sancionatorio del conjunto de la sesión.
 * Solo para su administrador, que registra lo que decide el Consejo.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.DefenseAnalysisManage)
@Controller('tenant/sanction-processes/:processId')
export class DefenseAnalysisController {
  constructor(
    private readonly analyses: DefenseAnalysisService,
    private readonly queries: DefenseAnalysisQueryService,
  ) {}

  /** Responde 202: el agente trabaja en segundo plano; consultar el análisis para ver el resultado. */
  @Post('defense-analyses')
  @HttpCode(HttpStatus.ACCEPTED)
  start(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() { stage }: StartDefenseAnalysisDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.analyses.start(
      tenantId,
      processId,
      stage,
      auditActorOf(principal, meta),
    );
  }

  @Get('defense-analyses')
  @RequireCapability(Capability.SanctionsView, Capability.DefenseAnalysisManage)
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.queries.list(tenantId, processId);
  }

  @Get('defense-analyses/:analysisId')
  @RequireCapability(Capability.SanctionsView, Capability.DefenseAnalysisManage)
  view(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Param('analysisId', ParseUUIDPipe) analysisId: string,
  ) {
    return this.queries.view(tenantId, processId, analysisId);
  }

  @Post('defense-analyses/:analysisId/revisions')
  revise(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Param('analysisId', ParseUUIDPipe) analysisId: string,
    @Body() { comment }: ReviseDefenseCommentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.analyses.revise(
      tenantId,
      processId,
      analysisId,
      comment,
      auditActorOf(principal, meta),
    );
  }

  /** Decisiones del Consejo por etapa (las registran las acciones del flujo). */
  @Get('defense-decisions')
  @RequireCapability(Capability.SanctionsView, Capability.DefenseAnalysisManage)
  decisions(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.queries.decisionsOf(tenantId, processId);
  }
}
