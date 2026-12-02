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
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireMembershipRole,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import {
  ConfigureSanctionNumberingDto,
  CreateSanctionProcessDto,
  ListSanctionProcessesQueryDto,
  SanctionTypeParamDto,
} from './dto/sanction-process.dto';
import { SanctionProcessNumbering } from './sanction-process-numbering';
import { SanctionProcessesQueryService } from './sanction-processes-query.service';
import { SanctionProcessesService } from './sanction-processes.service';

/** Procesos sancionatorios del conjunto de la sesión; solo para su administrador. */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/sanction-processes')
export class SanctionProcessesController {
  constructor(
    private readonly processes: SanctionProcessesService,
    private readonly queries: SanctionProcessesQueryService,
    private readonly numbering: SanctionProcessNumbering,
  ) {}

  @Get()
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
  numberingOverview(@CurrentTenant() { tenantId }: TenantContext) {
    return this.numbering.overview(tenantId);
  }

  @Put('numbering/:type')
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
  detail(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queries.detail(tenantId, id);
  }
}
