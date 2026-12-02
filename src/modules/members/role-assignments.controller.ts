import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
} from '@nestjs/common';
import { ReasonDto } from '../../shared/http/reason.dto';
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
import { UpdateRoleAssignmentDto } from './dto/member.dto';
import { MembersService } from './members.service';

/** Edición y revocación de las asignaciones manuales del conjunto de la sesión. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.RolesAssign)
@Controller('tenant/role-assignments')
export class RoleAssignmentsController {
  constructor(private readonly members: MembersService) {}

  @Patch(':id')
  @DocumentUpload()
  update(
    @CurrentTenant() context: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleAssignmentDto,
    @UploadedFile(OptionalDocumentFilePipe)
    document: ValidatedDocumentFile | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.members.updateAssignment(
      context.tenantId,
      id,
      dto,
      document,
      tenantActorOf(principal, context, meta),
    );
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  revoke(
    @CurrentTenant() context: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReasonDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.members.revokeAssignment(
      context.tenantId,
      id,
      reason,
      tenantActorOf(principal, context, meta),
    );
  }
}
