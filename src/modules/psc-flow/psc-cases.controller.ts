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
import {
  PscEvidenceDetailsDto,
  PscIncidentDto,
  RegisterPscCaseDto,
  ReservePscEvidenceDto,
  VoidPscCaseDto,
} from './dto/psc-case.dto';
import { PscCasesQueryService } from './psc-cases-query.service';
import { PscCasesService } from './psc-cases.service';

const ProcessId = () => Param('processId', ParseUUIDPipe);
const AttachmentId = () => Param('attachmentId', ParseUUIDPipe);

/**
 * Registro del hecho de convivencia (FLUJO PSC, paso 5.1): requisitos,
 * vista previa de la unidad, alta, edición en REGISTRO, pruebas y anulación.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionsPscOpen)
@Controller('tenant/psc-cases')
export class PscCasesController {
  constructor(
    private readonly cases: PscCasesService,
    private readonly queries: PscCasesQueryService,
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
  @RequireCapability(Capability.SanctionsView, Capability.SanctionsPscOpen)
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
