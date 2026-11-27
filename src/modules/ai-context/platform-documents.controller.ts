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
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal } from '../auth/auth.types';
import {
  CurrentPrincipal,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import {
  DocumentFilePipe,
  DocumentUpload,
  OptionalDocumentFilePipe,
  type ValidatedDocumentFile,
} from '../context-documents/document-file';
import { AddContextDocumentDto } from '../context-documents/dto/add-context-document.dto';
import { UpdateContextDocumentDto } from '../context-documents/dto/update-context-document.dto';
import { PlatformDocumentsService } from './platform-documents.service';

/** Contexto global de ZEWA: solo tokens de alcance `global` (SUPERADMIN). */
@RequireScope(AuthScope.Global)
@Controller('admin/context/documents')
export class PlatformDocumentsController {
  constructor(private readonly documents: PlatformDocumentsService) {}

  @Get()
  list() {
    return this.documents.listViews();
  }

  @Post()
  @DocumentUpload()
  add(
    @Body() { name }: AddContextDocumentDto,
    @UploadedFile(DocumentFilePipe) file: ValidatedDocumentFile,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.documents.add({ ...file, name }, auditActorOf(principal, meta));
  }

  /** Renombra y/o reemplaza el archivo (`file` opcional). */
  @Patch(':id')
  @DocumentUpload()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { name }: UpdateContextDocumentDto,
    @UploadedFile(OptionalDocumentFilePipe)
    file: ValidatedDocumentFile | undefined,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.documents.update(
      id,
      { name, file },
      auditActorOf(principal, meta),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.documents.remove(id, auditActorOf(principal, meta));
  }
}
