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
  Put,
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
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { ConfirmFineClassificationDto } from '../fine-assessment/dto/fine-assessment.dto';
import {
  PscEvidenceDetailsDto,
  PscIncidentDto,
  RegisterPscCaseDto,
  ReservePscEvidenceDto,
  VoidPscCaseDto,
} from './dto/psc-case.dto';
import { PscClassificationService } from './psc-classification.service';
import { PscCasesQueryService } from './psc-cases-query.service';
import { PscCasesService } from './psc-cases.service';
import { PscSummonsService } from './psc-summons.service';

const ProcessId = () => Param('processId', ParseUUIDPipe);
const AttachmentId = () => Param('attachmentId', ParseUUIDPipe);

/**
 * Proceso de convivencia (FLUJO PSC): registro del hecho (paso 5.1:
 * requisitos, vista previa de la unidad, alta, edición en REGISTRO, pruebas y
 * anulación), su clasificación por el Consejo (paso 5.3: confirmar o
 * descartar) y la fijación del valor con la citación (pasos 5.4 y 5.5).
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionsPscOpen)
@Controller('tenant/psc-cases')
export class PscCasesController {
  constructor(
    private readonly cases: PscCasesService,
    private readonly queries: PscCasesQueryService,
    private readonly classification: PscClassificationService,
    private readonly summons: PscSummonsService,
  ) {}

  @Get('requirements')
  requirements(@CurrentTenant() { tenantId }: TenantContext) {
    return this.queries.requirementsOf(tenantId);
  }

  @Get('units/:propertyId')
  unit(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.queries.unit(tenantId, propertyId);
  }

  @Post()
  register(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: RegisterPscCaseDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.register(tenantId, dto, auditActorOf(principal, meta));
  }

  /** Ficha del hecho: el Consejo la consulta en solo lectura. */
  @Get(':processId')
  @RequireCapability(
    Capability.SanctionsView,
    Capability.SanctionsPscOpen,
    Capability.SanctionConciliationRecord,
  )
  detail(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
  ) {
    return this.queries.detail(tenantId, processId);
  }

  @Put(':processId')
  @HttpCode(HttpStatus.NO_CONTENT)
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() dto: PscIncidentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.update(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post(':processId/void')
  @HttpCode(HttpStatus.NO_CONTENT)
  void(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() { reason }: VoidPscCaseDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.void(
      tenantId,
      processId,
      reason,
      auditActorOf(principal, meta),
    );
  }

  /** Solo el Consejo, sin acta: REGISTRO → CLASIFICADO con el auto de apertura (CA-10). */
  @Post(':processId/classification')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability(Capability.FineClassificationConfirm)
  confirmClassification(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() dto: ConfirmFineClassificationDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.classification.confirm(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  /** El Consejo descarta el proceso porque el hecho no es sancionable (ANULADO). */
  @Post(':processId/discard')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability(Capability.FineClassificationConfirm)
  discard(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() { reason }: VoidPscCaseDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.classification.discard(
      tenantId,
      processId,
      reason,
      auditActorOf(principal, meta),
    );
  }

  /** Vista previa de la citación y la tasación; el administrador la consulta sin fijar nada. */
  @Get(':processId/summons/preview')
  @RequireCapability(
    Capability.SanctionsView,
    Capability.SanctionsPscOpen,
    Capability.FinesView,
    Capability.FineAssessmentConfirm,
  )
  summonsPreview(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
  ) {
    return this.summons.preview(tenantId, processId);
  }

  /** Solo el Consejo, sin acta: fija el valor y envía la citación (CA-04, CA-10.1). */
  @Post(':processId/summons')
  @RequireCapability(Capability.FineAssessmentConfirm)
  confirmSummons(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.summons.confirm(
      tenantId,
      processId,
      auditActorOf(principal, meta),
    );
  }

  @Post(':processId/evidence')
  reserveEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() dto: ReservePscEvidenceDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.reserveEvidence(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post(':processId/evidence/:attachmentId/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  confirmEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @AttachmentId() attachmentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.confirmEvidence(
      tenantId,
      processId,
      attachmentId,
      auditActorOf(principal, meta),
    );
  }

  @Patch(':processId/evidence/:attachmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  updateEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @AttachmentId() attachmentId: string,
    @Body() dto: PscEvidenceDetailsDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.updateEvidence(
      tenantId,
      processId,
      attachmentId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Delete(':processId/evidence/:attachmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeEvidence(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @AttachmentId() attachmentId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.cases.removeEvidence(
      tenantId,
      processId,
      attachmentId,
      auditActorOf(principal, meta),
    );
  }
}
