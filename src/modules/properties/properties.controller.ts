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
  type StreamableFile,
  UploadedFile,
} from '@nestjs/common';
import { csvAttachment, CsvFilePipe, CsvUpload } from '../../shared/csv';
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
  ListPropertiesQueryDto,
  PropertyDto,
  UpdatePropertyDto,
} from './dto/property.dto';
import { PropertiesImportService } from './properties-import.service';
import { PropertiesQueryService } from './properties-query.service';
import { PropertiesService } from './properties.service';

/** Inmuebles del conjunto de la sesión; solo para su administrador. */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/properties')
export class PropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly queries: PropertiesQueryService,
    private readonly importer: PropertiesImportService,
  ) {}

  @Get()
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListPropertiesQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Get('summary')
  summary(@CurrentTenant() { tenantId }: TenantContext) {
    return this.queries.summary(tenantId);
  }

  @Get('import-template')
  template(): StreamableFile {
    return csvAttachment(this.importer.template(), 'plantilla-inmuebles.csv');
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  @CsvUpload()
  import(
    @CurrentTenant() { tenantId }: TenantContext,
    @UploadedFile(CsvFilePipe) content: Buffer,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.importer.import(
      tenantId,
      content,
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

  @Post()
  create(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: PropertyDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.properties.create(tenantId, dto, auditActorOf(principal, meta));
  }

  @Patch(':id')
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.properties.update(
      tenantId,
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.properties.remove(tenantId, id, auditActorOf(principal, meta));
  }
}
