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
  UploadedFile,
  UploadedFiles,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal } from '../auth/auth.types';
import {
  CurrentPrincipal,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import {
  LogoFilePipe,
  LogoUpload,
  type ValidatedLogo,
} from '../tenants/tenant-logo';
import { AddTenantDocumentDto } from '../tenants/dto/add-tenant-document.dto';
import {
  DocumentFilePipe,
  DocumentUpload,
  type ValidatedDocumentFile,
} from '../tenants/tenant-document-file';
import { AdminClientsQueryService } from './admin-clients-query.service';
import { AdminClientsService } from './admin-clients.service';
import {
  type ClientFiles,
  ClientFilesPipe,
  ClientFilesUpload,
} from './client-files';
import {
  ChangeClientStatusDto,
  CreateClientDto,
  ListClientsQueryDto,
  UpdateClientDto,
} from './dto/client.dto';

/** Panel global: solo tokens de alcance `global` (SUPERADMIN). */
@RequireScope(AuthScope.Global)
@Controller('admin/clients')
export class AdminClientsController {
  constructor(
    private readonly clients: AdminClientsService,
    private readonly queries: AdminClientsQueryService,
  ) {}

  @Post()
  @ClientFilesUpload()
  create(
    @Body() dto: CreateClientDto,
    @UploadedFiles(ClientFilesPipe) files: ClientFiles,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.create(dto, files, actor, meta);
  }

  @Get()
  list(@Query() query: ListClientsQueryDto) {
    return this.queries.list(query);
  }

  @Get('stats')
  stats() {
    return this.queries.stats();
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.queries.detail(id);
  }

  @Patch(':id')
  @LogoUpload()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClientDto,
    @UploadedFile(LogoFilePipe) logo: ValidatedLogo | undefined,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.update(id, dto, logo, actor, meta);
  }

  /** Agrega un documento de contexto (cualquier formato) con su nombre. */
  @Post(':id/documents')
  @DocumentUpload()
  addDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { name }: AddTenantDocumentDto,
    @UploadedFile(DocumentFilePipe) file: ValidatedDocumentFile,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.addDocument(id, { ...file, name }, actor, meta);
  }

  @Delete(':id/documents/:documentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.removeDocument(id, documentId, actor, meta);
  }

  @Patch(':id/status')
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeClientStatusDto,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.changeStatus(id, dto, actor, meta);
  }

  @Post(':id/resend-invitation')
  @HttpCode(HttpStatus.OK)
  resendInvitation(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.resendInvitation(id, actor, meta);
  }
}
