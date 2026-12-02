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
  UploadedFiles,
} from '@nestjs/common';
import { csvAttachment, CsvFilePipe, CsvUpload } from '../../shared/csv';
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
import { AddContextDocumentDto } from '../context-documents/dto/add-context-document.dto';
import {
  DocumentFilePipe,
  DocumentUpload,
  OptionalDocumentFilePipe,
  type ValidatedDocumentFile,
} from '../context-documents/document-file';
import { UpdateContextDocumentDto } from '../context-documents/dto/update-context-document.dto';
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
  UnitLocationSchemeDto,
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

  /** Plantilla con las columnas del esquema elegido en el formulario (`?unitSectionLabel=&unitLabel=`). */
  @Get('structure-template')
  structureTemplate(@Query() scheme: UnitLocationSchemeDto): StreamableFile {
    return csvAttachment(
      this.clients.structureTemplate(scheme),
      'plantilla-estructura.csv',
    );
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

  /** Esquema de ubicación y unidades del conjunto: la única fuente de esos valores. */
  @Get(':id/structure')
  structure(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.structureOf(id);
  }

  @Get(':id/structure-template')
  async clientStructureTemplate(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    return csvAttachment(
      await this.clients.clientStructureTemplate(id),
      'plantilla-estructura.csv',
    );
  }

  @Post(':id/structure/import')
  @HttpCode(HttpStatus.OK)
  @CsvUpload()
  importStructure(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile(CsvFilePipe) content: Buffer,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.importStructure(id, content, actor, meta);
  }

  /** Retira una unidad sin personas ni poderes registrados. */
  @Delete(':id/structure/:propertyId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeUnit(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.removeUnit(id, propertyId, actor, meta);
  }

  @Get(':id/documents')
  listDocuments(@Param('id', ParseUUIDPipe) id: string) {
    return this.clients.listDocuments(id);
  }

  /** Agrega un documento de contexto (cualquier formato) con su nombre. */
  @Post(':id/documents')
  @DocumentUpload()
  addDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { name }: AddContextDocumentDto,
    @UploadedFile(DocumentFilePipe) file: ValidatedDocumentFile,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.addDocument(id, { ...file, name }, actor, meta);
  }

  /** Renombra y/o reemplaza el archivo (`file` opcional). */
  @Patch(':id/documents/:documentId')
  @DocumentUpload()
  updateDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() { name }: UpdateContextDocumentDto,
    @UploadedFile(OptionalDocumentFilePipe)
    file: ValidatedDocumentFile | undefined,
    @CurrentPrincipal() actor: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.clients.updateDocument(
      id,
      documentId,
      { name, file },
      actor,
      meta,
    );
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
