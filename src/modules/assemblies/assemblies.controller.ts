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
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireMembershipRole,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { AssembliesQueryService } from './assemblies-query.service';
import { AssembliesService } from './assemblies.service';
import {
  AssemblyDto,
  ListAssembliesQueryDto,
  RequestDocumentUploadDto,
} from './dto/assembly.dto';

/** Asambleas generales del conjunto de la sesión; solo para su administrador. */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/assemblies')
export class AssembliesController {
  constructor(
    private readonly assemblies: AssembliesService,
    private readonly queries: AssembliesQueryService,
  ) {}

  @Get()
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListAssembliesQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Post()
  create(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: AssemblyDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.assemblies.create(tenantId, dto, auditActorOf(principal, meta));
  }

  @Get(':id')
  detail(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queries.detail(tenantId, id);
  }

  @Patch(':id')
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssemblyDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.assemblies.update(
      tenantId,
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post(':id/documents')
  requestUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestDocumentUploadDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.assemblies.requestUpload(
      tenantId,
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post(':id/documents/:documentId/confirm')
  @HttpCode(HttpStatus.OK)
  confirmUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.assemblies.confirmUpload(
      tenantId,
      id,
      documentId,
      auditActorOf(principal, meta),
    );
  }

  @Delete(':id/documents/:documentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelPendingUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.assemblies.cancelPendingUpload(tenantId, id, documentId);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  close(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.assemblies.close(tenantId, id, auditActorOf(principal, meta));
  }
}
