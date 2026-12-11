import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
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
import { CouncilCaseActions } from './actions/council-case-actions';
import { OfficeCaseActions } from './actions/office-case-actions';
import {
  AppealDecisionDto,
  DefenseDecisionDto,
  JudicialInquiryDto,
  JudicialRulingDto,
  MarkPaidDto,
  MeasureApplicationDto,
  NoDefenseResolutionDto,
  PhysicalNoticeDto,
  PhysicalSubmissionDto,
  ReserveAttachmentDto,
} from './dto/sanction-case.dto';
import { SanctionAttachmentOrigin } from './entities/sanction-attachment.entity';
import { CaseQueryService } from './queries/case-query.service';
import { SanctionAttachments } from './sanction-attachments.service';

/** Orígenes de archivo que se suben desde la zona del conjunto (en la ruta). */
enum TenantAttachmentRoute {
  CouncilSupport = 'council-support',
  Judicial = 'judicial',
  PhysicalNotice = 'physical-notice',
  Defense = 'defense',
  Appeal = 'appeal',
}

const ORIGIN_OF_ROUTE = {
  [TenantAttachmentRoute.CouncilSupport]:
    SanctionAttachmentOrigin.CouncilSupport,
  [TenantAttachmentRoute.Judicial]: SanctionAttachmentOrigin.Judicial,
  [TenantAttachmentRoute.PhysicalNotice]:
    SanctionAttachmentOrigin.PhysicalNotice,
  [TenantAttachmentRoute.Defense]: SanctionAttachmentOrigin.Defense,
  [TenantAttachmentRoute.Appeal]: SanctionAttachmentOrigin.Appeal,
} as const;

const ATTACHMENT_CAPABILITIES = [
  Capability.SanctionsCouncilDecide,
  Capability.SanctionNoticesManage,
] as const;

/**
 * Expediente sancionatorio del conjunto (IPA y PSC): consulta y acciones de
 * cada rol según la tabla de roles del flujo. El estado del expediente decide
 * si la acción procede (409 si no).
 */
@RequireScope(AuthScope.Tenant)
@Controller('tenant/sanction-processes/:processId')
export class SanctionCaseController {
  constructor(
    private readonly queries: CaseQueryService,
    private readonly council: CouncilCaseActions,
    private readonly office: OfficeCaseActions,
    private readonly attachments: SanctionAttachments,
  ) {}

  @Get('case')
  @RequireCapability(Capability.SanctionsView)
  detail(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
  ) {
    return this.queries.detail(tenantId, processId);
  }

  @Post('decisions/defense')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionsCouncilDecide)
  decideDefense(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: DefenseDecisionDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.decideDefense(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('decisions/no-defense')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionsCouncilDecide)
  resolveWithoutDefense(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: NoDefenseResolutionDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.resolveWithoutDefense(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('decisions/appeal')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionsCouncilDecide)
  decideAppeal(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: AppealDecisionDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.decideAppeal(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('judicial-inquiry')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionsCouncilDecide)
  answerJudicialInquiry(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: JudicialInquiryDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.answerJudicialInquiry(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('judicial-ruling')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionsCouncilDecide)
  recordJudicialRuling(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: JudicialRulingDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.council.recordJudicialRuling(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('accounting/charge')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionAccountingCharge)
  markCharged(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.markCharged(
      tenantId,
      processId,
      auditActorOf(principal, meta),
    );
  }

  @Post('accounting/pending-payment')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionPaymentsManage)
  markPaymentPending(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.markPaymentPending(
      tenantId,
      processId,
      auditActorOf(principal, meta),
    );
  }

  @Post('accounting/paid')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionPaymentsManage)
  markPaid(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: MarkPaidDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.markPaid(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('measure-application')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionMeasuresManage)
  recordMeasureApplication(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: MeasureApplicationDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.recordMeasureApplication(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('documents/:documentId/physical-notices')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability(Capability.SanctionNoticesManage)
  recordPhysicalNotice(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: PhysicalNoticeDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.recordPhysicalNotice(
      tenantId,
      processId,
      documentId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('submissions/physical')
  @HttpCode(HttpStatus.OK)
  @RequireCapability(Capability.SanctionNoticesManage)
  recordPhysicalSubmission(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: PhysicalSubmissionDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.recordPhysicalSubmission(
      tenantId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }

  /** Soporte escaneado de los descargos radicados en físico. */
  @Post('attachments/defense')
  @RequireCapability(Capability.SanctionNoticesManage)
  reserveDefenseSupport(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: ReserveAttachmentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.reserveAttachment(
      tenantId,
      processId,
      SanctionAttachmentOrigin.Defense,
      dto,
      auditActorOf(principal, meta),
    );
  }

  /** Soporte escaneado del recurso de reposición radicado en físico. */
  @Post('attachments/appeal')
  @RequireCapability(Capability.SanctionNoticesManage)
  reserveAppealSupport(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: ReserveAttachmentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.reserveAttachment(
      tenantId,
      processId,
      SanctionAttachmentOrigin.Appeal,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('attachments/council-support')
  @RequireCapability(Capability.SanctionsCouncilDecide)
  reserveCouncilSupport(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: ReserveAttachmentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.reserveAttachment(
      tenantId,
      processId,
      SanctionAttachmentOrigin.CouncilSupport,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('attachments/judicial')
  @RequireCapability(Capability.SanctionsCouncilDecide)
  reserveJudicial(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: ReserveAttachmentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.reserveAttachment(
      tenantId,
      processId,
      SanctionAttachmentOrigin.Judicial,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('attachments/physical-notice')
  @RequireCapability(Capability.SanctionNoticesManage)
  reservePhysicalNotice(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: ReserveAttachmentDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.office.reserveAttachment(
      tenantId,
      processId,
      SanctionAttachmentOrigin.PhysicalNotice,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post('attachments/:origin/:attachmentId/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability(...ATTACHMENT_CAPABILITIES)
  confirmAttachment(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Param('origin', new ParseEnumPipe(TenantAttachmentRoute))
    origin: TenantAttachmentRoute,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.attachments.confirm(
      { tenantId, processId, origin: ORIGIN_OF_ROUTE[origin] },
      attachmentId,
    );
  }

  @Delete('attachments/:origin/:attachmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireCapability(...ATTACHMENT_CAPABILITIES)
  cancelAttachment(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Param('origin', new ParseEnumPipe(TenantAttachmentRoute))
    origin: TenantAttachmentRoute,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.attachments.cancel(
      { tenantId, processId, origin: ORIGIN_OF_ROUTE[origin] },
      attachmentId,
    );
  }
}
