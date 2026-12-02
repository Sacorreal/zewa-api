import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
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
  DocumentUpload,
  OptionalDocumentFilePipe,
  type ValidatedDocumentFile,
} from '../context-documents/document-file';
import { tenantActorOf } from '../role-assignments/tenant-actor';
import {
  AssignRoleDto,
  ChangeMembershipStatusDto,
  LinkMemberDto,
  ListMembersQueryDto,
} from './dto/member.dto';
import { MembersQueryService } from './members-query.service';
import { MembersService } from './members.service';

/**
 * «Roles y responsabilidades»: personas del conjunto de la sesión, sus
 * roles y su vinculación. Las asignaciones con contrato llegan como
 * multipart con el documento en `file` (PDF opcional).
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.RolesAssign)
@Controller('tenant/members')
export class MembersController {
  constructor(
    private readonly members: MembersService,
    private readonly queries: MembersQueryService,
  ) {}

  @Get()
  @RequireCapability(Capability.MembersView)
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListMembersQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Get(':id')
  @RequireCapability(Capability.MembersView)
  detail(
    @CurrentTenant() { tenantId, membershipId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queries.detail(tenantId, id, membershipId);
  }

  @Post()
  @DocumentUpload()
  link(
    @CurrentTenant() context: TenantContext,
    @Body() dto: LinkMemberDto,
    @UploadedFile(OptionalDocumentFilePipe)
    document: ValidatedDocumentFile | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.members.link(
      context.tenantId,
      dto,
      document,
      tenantActorOf(principal, context, meta),
    );
  }

  @Post(':id/roles')
  @DocumentUpload()
  assign(
    @CurrentTenant() context: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignRoleDto,
    @UploadedFile(OptionalDocumentFilePipe)
    document: ValidatedDocumentFile | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.members.assign(
      context.tenantId,
      id,
      dto,
      document,
      tenantActorOf(principal, context, meta),
    );
  }

  @Patch(':id/status')
  @RequireCapability(Capability.MembersManage)
  changeStatus(
    @CurrentTenant() context: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeMembershipStatusDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.members.changeStatus(
      context.tenantId,
      id,
      dto,
      tenantActorOf(principal, context, meta),
    );
  }
}
