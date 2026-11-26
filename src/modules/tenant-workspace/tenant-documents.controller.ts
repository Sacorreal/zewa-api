import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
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
import { AddTenantDocumentDto } from '../tenants/dto/add-tenant-document.dto';
import {
  DocumentFilePipe,
  DocumentUpload,
  type ValidatedDocumentFile,
} from '../tenants/tenant-document-file';
import { TenantDocumentsService } from '../tenants/tenant-documents.service';
import { MembershipRoleName } from '../users/entities/membership-role.entity';

/**
 * Documentos de contexto del agente de IA, administrados por el propio
 * conjunto. El tenant sale de la membresía (`@CurrentTenant()`), nunca del cliente.
 */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/documents')
export class TenantDocumentsController {
  constructor(private readonly documents: TenantDocumentsService) {}

  @Get()
  list(@CurrentTenant() { tenantId }: TenantContext) {
    return this.documents.listViews(tenantId);
  }

  @Post()
  @DocumentUpload()
  add(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { name }: AddTenantDocumentDto,
    @UploadedFile(DocumentFilePipe) file: ValidatedDocumentFile,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.documents.add(
      tenantId,
      { ...file, name },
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
    return this.documents.remove(tenantId, id, auditActorOf(principal, meta));
  }
}
