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
  UploadedFile,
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
import { AddContextDocumentDto } from '../context-documents/dto/add-context-document.dto';
import {
  DocumentFilePipe,
  DocumentUpload,
  OptionalDocumentFilePipe,
  type ValidatedDocumentFile,
} from '../context-documents/document-file';
import { UpdateContextDocumentDto } from '../context-documents/dto/update-context-document.dto';
import { TenantDocumentsService } from '../tenants/tenant-documents.service';

/**
 * Documentos de contexto del agente de IA, administrados por el propio
 * conjunto. El tenant sale de la membresía (`@CurrentTenant()`), nunca del cliente.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.TenantDocumentsManage)
@Controller('tenant/documents')
export class TenantDocumentsController {
  constructor(private readonly documents: TenantDocumentsService) {}

  @Get()
  @RequireCapability(
    Capability.TenantDocumentsView,
    Capability.TenantDocumentsManage,
  )
  list(@CurrentTenant() { tenantId }: TenantContext) {
    return this.documents.listViews(tenantId);
  }

  @Post()
  @DocumentUpload()
  add(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { name }: AddContextDocumentDto,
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

  /** Renombra y/o reemplaza el archivo (`file` opcional). */
  @Patch(':id')
  @DocumentUpload()
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { name }: UpdateContextDocumentDto,
    @UploadedFile(OptionalDocumentFilePipe)
    file: ValidatedDocumentFile | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.documents.update(
      tenantId,
      id,
      { name, file },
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
