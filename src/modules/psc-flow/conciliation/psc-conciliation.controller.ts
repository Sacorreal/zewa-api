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
  Put,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../../shared/http/request-meta.decorator';
import { RateLimit } from '../../../shared/security/rate-limit';
import { auditActorOf } from '../../audit/audit-actor';
import { AuthScope } from '../../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  Public,
  RequireScope,
} from '../../auth/decorators/auth.decorators';
import { Capability } from '../../authorization/capability-keys';
import { RequireCapability } from '../../authorization/decorators/require-capability.decorator';
import { ReserveAttachmentDto } from '../../sanction-cases/dto/sanction-case.dto';
import { PscConciliationStageSettings } from './conciliation-stage-settings';
import {
  ConciliationWaiverTokenDto,
  RecordConciliationOutcomeDto,
  ScheduleConciliationHearingDto,
  UpdateConciliationStageDto,
  WaiveConciliationDto,
} from './dto/psc-conciliation.dto';
import { PscConciliationQueryService } from './psc-conciliation-query.service';
import { PscConciliationService } from './psc-conciliation.service';

const ProcessId = () => Param('processId', ParseUUIDPipe);

/** Lo que hace el comité de convivencia en la conciliación previa (paso 5.3.1). */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionConciliationRecord)
@Controller('tenant/psc-cases/:processId/conciliation')
export class PscConciliationController {
  constructor(private readonly conciliations: PscConciliationService) {}

  /** Programa o reprograma (una vez) la audiencia y envía la invitación. */
  @Post('hearing')
  @HttpCode(HttpStatus.NO_CONTENT)
  schedule(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() dto: ScheduleConciliationHearingDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.conciliations.schedule(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('outcome')
  @HttpCode(HttpStatus.NO_CONTENT)
  recordOutcome(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() dto: RecordConciliationOutcomeDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.conciliations.recordOutcome(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  /** Acta de la audiencia o escrito de renuncia: reservar → `PUT` → confirmar. */
  @Post('attachments')
  reserveRecord(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Body() dto: ReserveAttachmentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.conciliations.reserveRecord(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('attachments/:attachmentId/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  confirmRecord(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.conciliations.confirmRecord(tenantId, processId, attachmentId);
  }

  @Delete('attachments/:attachmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelRecord(
    @CurrentTenant() { tenantId }: TenantContext,
    @ProcessId() processId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.conciliations.cancelRecord(tenantId, processId, attachmentId);
  }
}

/** Bandeja de conciliaciones del comité. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(
  Capability.SanctionConciliationRecord,
  Capability.SanctionsView,
)
@Controller('tenant/psc-conciliations')
export class PscConciliationsController {
  constructor(private readonly queries: PscConciliationQueryService) {}

  @Get()
  list(@CurrentTenant() { tenantId }: TenantContext) {
    return this.queries.list(tenantId);
  }
}

/** Habilitación de la etapa de conciliación previa del conjunto (CA-12). */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.SanctionsView, Capability.SanctionSettingsManage)
@Controller('tenant/sanction-settings/conciliation-stage')
export class ConciliationStageController {
  constructor(private readonly settings: PscConciliationStageSettings) {}

  @Get()
  view(@CurrentTenant() { tenantId }: TenantContext) {
    return this.settings.view(tenantId);
  }

  @Put()
  @RequireCapability(Capability.SanctionSettingsManage)
  update(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: UpdateConciliationStageDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.settings.update(
      tenantId,
      dto.enabled,
      auditActorOf(principal, meta),
    );
  }
}

/** Renuncia a la conciliación por el enlace del correo (sin login; el token es la credencial). */
@Public()
@RateLimit('sanctionCasePublic')
@Controller('public/psc-conciliation-waivers')
export class ConciliationWaiverController {
  constructor(
    private readonly conciliations: PscConciliationService,
    private readonly queries: PscConciliationQueryService,
  ) {}

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() { token }: ConciliationWaiverTokenDto) {
    return this.queries.waiverView(token);
  }

  @Post('waive')
  @HttpCode(HttpStatus.NO_CONTENT)
  waive(@Body() { token, reason }: WaiveConciliationDto) {
    return this.conciliations.waive(token, reason ?? null);
  }
}
