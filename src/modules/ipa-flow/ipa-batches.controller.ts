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
  StreamableFile,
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
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { ReserveAttachmentDto } from '../sanction-cases/dto/sanction-case.dto';
import {
  AddIpaBatchItemDto,
  CreateIpaBatchDto,
  UpdateIpaBatchItemDto,
} from './dto/ipa-batch.dto';
import { IpaBatchConfirmation } from './ipa-batch-confirmation';
import { IpaBatchesService } from './ipa-batches.service';

const BatchId = () => Param('batchId', ParseUUIDPipe);
const ItemId = () => Param('itemId', ParseUUIDPipe);

/**
 * Apertura de procesos IPA (pasos 3.1 a 3.3): listado de unidades de una
 * asamblea cerrada, vista previa de la tasación y confirmación.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionsIpaOpen)
@Controller('tenant/ipa-batches')
export class IpaBatchesController {
  constructor(
    private readonly batches: IpaBatchesService,
    private readonly confirmation: IpaBatchConfirmation,
  ) {}

  @Get('eligible-assemblies')
  eligibleAssemblies(@CurrentTenant() { tenantId }: TenantContext) {
    return this.batches.eligibleAssemblies(tenantId);
  }

  @Get('import-template')
  async template(
    @CurrentTenant() { tenantId }: TenantContext,
  ): Promise<StreamableFile> {
    return csvAttachment(
      await this.batches.template(tenantId),
      'plantilla-procesos-ipa.csv',
    );
  }

  @Get()
  @RequireCapability(Capability.SanctionsView, Capability.SanctionsIpaOpen)
  list(@CurrentTenant() { tenantId }: TenantContext) {
    return this.batches.list(tenantId);
  }

  @Post()
  create(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { assemblyId }: CreateIpaBatchDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.batches.create(
      tenantId,
      assemblyId,
      auditActorOf(principal, meta),
    );
  }

  @Get(':batchId')
  @RequireCapability(Capability.SanctionsView, Capability.SanctionsIpaOpen)
  detail(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
  ) {
    return this.batches.detail(tenantId, batchId);
  }

  @Delete(':batchId')
  @HttpCode(HttpStatus.NO_CONTENT)
  discard(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.batches.discard(
      tenantId,
      batchId,
      auditActorOf(principal, meta),
    );
  }

  @Post(':batchId/items')
  addItem(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @Body() dto: AddIpaBatchItemDto,
  ) {
    return this.batches.addItem(tenantId, batchId, dto);
  }

  @Post(':batchId/items/import')
  @HttpCode(HttpStatus.OK)
  @CsvUpload()
  import(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @UploadedFile(CsvFilePipe) content: Buffer,
  ) {
    return this.batches.import(tenantId, batchId, content);
  }

  @Patch(':batchId/items/:itemId')
  updateItem(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @ItemId() itemId: string,
    @Body() dto: UpdateIpaBatchItemDto,
  ) {
    return this.batches.updateItem(tenantId, batchId, itemId, dto);
  }

  @Delete(':batchId/items/:itemId')
  removeItem(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @ItemId() itemId: string,
  ) {
    return this.batches.removeItem(tenantId, batchId, itemId);
  }

  @Post(':batchId/items/:itemId/evidence')
  reserveEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @ItemId() itemId: string,
    @Body() dto: ReserveAttachmentDto,
  ) {
    return this.batches.reserveEvidence(tenantId, batchId, itemId, dto);
  }

  @Post(':batchId/items/:itemId/evidence/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  confirmEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @ItemId() itemId: string,
  ) {
    return this.batches.confirmEvidence(tenantId, batchId, itemId);
  }

  @Delete(':batchId/items/:itemId/evidence')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @ItemId() itemId: string,
  ) {
    return this.batches.removeEvidence(tenantId, batchId, itemId);
  }

  @Post(':batchId/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentTenant() { tenantId }: TenantContext,
    @BatchId() batchId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.confirmation.confirm(
      tenantId,
      batchId,
      auditActorOf(principal, meta),
    );
  }
}
