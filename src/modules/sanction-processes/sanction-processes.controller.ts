import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
  ConfigureSanctionNumberingDto,
  CreateSanctionProcessDto,
  ListSanctionProcessesQueryDto,
  SanctionTypeParamDto,
} from './dto/sanction-process.dto';
import { SanctionProcessNumbering } from './sanction-process-numbering';
import { SanctionProcessesQueryService } from './sanction-processes-query.service';
import { SanctionProcessesService } from './sanction-processes.service';

/** Procesos sancionatorios del conjunto de la sesión; requiere las capacidades indicadas. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionsManage)
@Controller('tenant/sanction-processes')
export class SanctionProcessesController {
  constructor(
    private readonly processes: SanctionProcessesService,
    private readonly queries: SanctionProcessesQueryService,
    private readonly numbering: SanctionProcessNumbering,
  ) {}

  @Get()
  @RequireCapability(Capability.SanctionsView, Capability.SanctionsManage)
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListSanctionProcessesQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  /** Lo usan los flujos de creación de cada tipo. */
  @Post()
  create(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: CreateSanctionProcessDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.processes.create(tenantId, dto, auditActorOf(principal, meta));
  }

  @Get('numbering')
  @RequireCapability(
    Capability.SanctionsView,
    Capability.SanctionNumberingManage,
  )
  numberingOverview(@CurrentTenant() { tenantId }: TenantContext) {
    return this.numbering.overview(tenantId);
  }

  @Put('numbering/:type')
  @RequireCapability(Capability.SanctionNumberingManage)
  configureNumbering(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param() { type }: SanctionTypeParamDto,
    @Body() { nextNumber }: ConfigureSanctionNumberingDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.numbering.configure(
      tenantId,
      type,
      nextNumber,
      auditActorOf(principal, meta),
    );
  }

  @Get(':id')
  @RequireCapability(Capability.SanctionsView, Capability.SanctionsManage)
  detail(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queries.detail(tenantId, id);
  }
}
