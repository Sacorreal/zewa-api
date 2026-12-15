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
  Query,
} from '@nestjs/common';
import { ReasonDto } from '../../shared/http/reason.dto';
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
import { CouncilMinutesNumbering } from './council-minutes-numbering';
import { CouncilMinutesSignatureRequests } from './council-minutes-signature-requests';
import { CouncilMinutesSigning } from './council-minutes-signing';
import { CouncilMinutesUploads } from './council-minutes-uploads';
import { CouncilSessionAttendance } from './council-session-attendance';
import { CouncilSessionsQueryService } from './council-sessions-query.service';
import { CouncilSessionsService } from './council-sessions.service';
import { ConfigureCouncilMinutesNumberingDto } from './dto/configure-council-minutes-numbering.dto';
import {
  AttendanceAnswerDto,
  CreateCouncilSessionDto,
  ListCouncilSessionsQueryDto,
  RequestMinutesUploadDto,
  SignatureAnswerDto,
  SignatureRequestDto,
} from './dto/council-session.dto';

const VIEW_OR_MANAGE = [
  Capability.CouncilSessionsView,
  Capability.CouncilSessionsManage,
] as const;

/**
 * Sesiones del Consejo del conjunto de la sesión. Gestionarlas es solo del
 * Consejo; el administrador consulta. Las rutas fijas van antes de `:id`.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.CouncilSessionsManage)
@Controller('tenant/council-sessions')
export class CouncilSessionsController {
  constructor(
    private readonly numbering: CouncilMinutesNumbering,
    private readonly sessions: CouncilSessionsService,
    private readonly queries: CouncilSessionsQueryService,
    private readonly attendance: CouncilSessionAttendance,
    private readonly minutes: CouncilMinutesUploads,
    private readonly signatureRequests: CouncilMinutesSignatureRequests,
    private readonly signing: CouncilMinutesSigning,
  ) {}

  @Get('numbering')
  @RequireCapability(...VIEW_OR_MANAGE)
  numberingOverview(@CurrentTenant() { tenantId }: TenantContext) {
    return this.numbering.overview(tenantId);
  }

  @Put('numbering')
  configureNumbering(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() { nextNumber }: ConfigureCouncilMinutesNumberingDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.numbering.configure(
      tenantId,
      nextNumber,
      auditActorOf(principal, meta),
    );
  }

  @Get('convocation-recipients')
  @RequireCapability(...VIEW_OR_MANAGE)
  convocationRecipients(@CurrentTenant() { tenantId }: TenantContext) {
    return this.queries.convocationRecipients(tenantId);
  }

  @Get()
  @RequireCapability(...VIEW_OR_MANAGE)
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListCouncilSessionsQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Post()
  create(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: CreateCouncilSessionDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.sessions.create(tenantId, dto, auditActorOf(principal, meta));
  }

  @Get(':id')
  @RequireCapability(...VIEW_OR_MANAGE)
  detail(
    @CurrentTenant() { tenantId, membershipId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.queries.detail(tenantId, id, membershipId);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancel(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReasonDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.sessions.cancel(
      tenantId,
      id,
      reason,
      auditActorOf(principal, meta),
    );
  }

  @Post(':id/invitees/:inviteeId/resend')
  @HttpCode(HttpStatus.NO_CONTENT)
  resendInvitation(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('inviteeId', ParseUUIDPipe) inviteeId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.sessions.resendInvitation(
      tenantId,
      id,
      inviteeId,
      auditActorOf(principal, meta),
    );
  }

  /** El consejero responde su propia convocatoria desde la sesión iniciada. */
  @Post(':id/my-response')
  @HttpCode(HttpStatus.OK)
  respondAsMember(
    @CurrentTenant() { tenantId, membershipId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() answer: AttendanceAnswerDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.attendance.respondAsMember(
      tenantId,
      id,
      membershipId,
      answer,
      auditActorOf(principal, meta),
    );
  }

  /** Reserva la subida del acta (primera carga o reemplazo) y entrega la URL de `PUT`. */
  @Post(':id/minutes')
  requestMinutesUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() file: RequestMinutesUploadDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.minutes.reserve(
      tenantId,
      id,
      file,
      auditActorOf(principal, meta),
    );
  }

  /** Verifica el PDF subido y lo incorpora; la primera vez asigna el consecutivo. */
  @Post(':id/minutes/confirm')
  @HttpCode(HttpStatus.OK)
  confirmMinutesUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.minutes.confirm(tenantId, id, auditActorOf(principal, meta));
  }

  /** Libera la reserva si el envío del archivo falló. */
  @Delete(':id/minutes/upload')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelMinutesUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.minutes.cancel(tenantId, id);
  }

  /** Miembros activos que se pueden incluir entre los firmantes del acta. */
  @Get(':id/signature-candidates')
  @RequireCapability(...VIEW_OR_MANAGE)
  signatureCandidates(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.signatureRequests.candidates(tenantId, id);
  }

  /** Envía el acta a firma: firmantes y rol de cada uno en la sesión. */
  @Post(':id/signature-requests')
  @HttpCode(HttpStatus.NO_CONTENT)
  requestSignatures(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SignatureRequestDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.signatureRequests.request(
      tenantId,
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post(':id/signers/:signerId/resend')
  @HttpCode(HttpStatus.NO_CONTENT)
  resendSignatureRequest(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('signerId', ParseUUIDPipe) signerId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.signatureRequests.resend(
      tenantId,
      id,
      signerId,
      auditActorOf(principal, meta),
    );
  }

  /** El consejero firmante responde desde su sesión iniciada (misma evidencia). */
  @Post(':id/my-signature')
  @HttpCode(HttpStatus.OK)
  answerMySignature(
    @CurrentTenant() { tenantId, membershipId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SignatureAnswerDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.signing.answerAsMember(
      tenantId,
      id,
      membershipId,
      dto,
      auditActorOf(principal, meta),
    );
  }
}
