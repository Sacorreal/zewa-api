import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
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
import { FineAssessmentService } from './assessment/fine-assessment.service';
import { FineClassificationService } from './classification/fine-classification.service';
import {
  ClassificationOptionsQueryDto,
  ClassificationSimulationQueryDto,
} from './dto/fine-assessment.dto';

/**
 * Tasación de un proceso sancionatorio del conjunto de la sesión: clasificación
 * PSC (agente, opciones y simulación para el Consejo) y consulta del valor.
 * La confirmación de la conducta y la fijación del valor las hace el flujo de
 * cada tipo, porque cambian el estado del expediente. Las lecturas son de
 * quien pide, confirma o consulta la tasación.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(
  Capability.FineClassificationManage,
  Capability.FineClassificationConfirm,
  Capability.FinesView,
)
@Controller('tenant/sanction-processes/:processId')
export class FineProcessController {
  constructor(
    private readonly classifications: FineClassificationService,
    private readonly assessments: FineAssessmentService,
  ) {}

  /** Responde 202: el agente trabaja en segundo plano. */
  @Post('fine-classifications')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireCapability(Capability.FineClassificationManage)
  classify(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.classifications.request(
      tenantId,
      processId,
      auditActorOf(principal, meta),
    );
  }

  @Get('fine-classifications')
  listClassifications(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.classifications.list(tenantId, processId);
  }

  @Get('fine-classifications/:classificationId')
  classification(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Param('classificationId', ParseUUIDPipe) classificationId: string,
  ) {
    return this.classifications.view(tenantId, processId, classificationId);
  }

  /** `null` mientras el Consejo no haya confirmado la conducta. */
  @Get('fine-classification/confirmation')
  confirmation(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.classifications.confirmation(tenantId, processId);
  }

  /** Conductas de la tabla con el valor y la conciliación que resultarían (CA-24). */
  @Get('fine-classification/options')
  classificationOptions(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Query() { classificationId }: ClassificationOptionsQueryDto,
  ) {
    return this.classifications.options(tenantId, processId, classificationId);
  }

  /** Valor y conciliación de una conducta con sus modificadores, sin guardar. */
  @Get('fine-classification/simulation')
  simulateClassification(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Query() query: ClassificationSimulationQueryDto,
  ) {
    return this.classifications.simulate(tenantId, processId, query);
  }

  /** `null` mientras el flujo no haya fijado el valor. */
  @Get('fine-assessment')
  assessment(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.assessments.view(tenantId, processId);
  }

  /** Cálculo con los datos actuales, sin guardar. */
  @Get('fine-assessment/preview')
  preview(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.assessments.preview(tenantId, processId);
  }
}
