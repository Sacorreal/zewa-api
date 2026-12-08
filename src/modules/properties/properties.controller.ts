import {
  Body,
  Controller,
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
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { ListPropertiesQueryDto, UpdatePropertyDto } from './dto/property.dto';
import { PropertiesImportService } from './properties-import.service';
import { PropertiesQueryService } from './properties-query.service';
import { PropertiesService } from './properties.service';

/**
 * Inmuebles del conjunto de la sesión; solo para su administrador, que completa
 * coeficiente, expensa común y ocupación. Crearlos o retirarlos es parte de la estructura (SUPERADMIN).
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.PropertiesManage)
@Controller('tenant/properties')
export class PropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly queries: PropertiesQueryService,
    private readonly importer: PropertiesImportService,
  ) {}

  @Get()
  @RequireCapability(Capability.PropertiesView, Capability.PropertiesManage)
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListPropertiesQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Get('summary')
  @RequireCapability(Capability.PropertiesView, Capability.PropertiesManage)
  summary(@CurrentTenant() { tenantId }: TenantContext) {
    return this.queries.summary(tenantId);
  }

  @Get('import-template')
  async template(
    @CurrentTenant() { tenantId }: TenantContext,
  ): Promise<StreamableFile> {
    return csvAttachment(
      await this.importer.template(tenantId),
      'plantilla-inmuebles.csv',
    );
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
  @RequireCapability(Capability.PropertiesView, Capability.PropertiesManage)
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
}
