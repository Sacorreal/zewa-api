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
import { CensusImportService } from './census-import.service';
import { CensusQueryService } from './census-query.service';
import { CensusService } from './census.service';
import {
  ListCensusQueryDto,
  RegisterOccupantDto,
  UpdateOccupantDto,
} from './dto/occupant.dto';

/** Censo de propietarios y arrendatarios; solo para el administrador del conjunto. */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant')
export class CensusController {
  constructor(
    private readonly census: CensusService,
    private readonly queries: CensusQueryService,
    private readonly importer: CensusImportService,
  ) {}

  @Get('census')
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListCensusQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Get('census/import-template')
  async template(
    @CurrentTenant() { tenantId }: TenantContext,
  ): Promise<StreamableFile> {
    return csvAttachment(
      await this.importer.template(tenantId),
      'plantilla-censo.csv',
    );
  }

  @Post('census/import')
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

  @Post('properties/:propertyId/occupants')
  register(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: RegisterOccupantDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.census.register(
      tenantId,
      propertyId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Patch('occupants/:id')
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOccupantDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.census.update(tenantId, id, dto, auditActorOf(principal, meta));
  }

  @Delete('occupants/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.census.remove(tenantId, id, auditActorOf(principal, meta));
  }
}
