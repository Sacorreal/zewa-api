import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { ReasonDto } from '../../shared/http/reason.dto';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import {
  DocumentFilePipe,
  DocumentUpload,
  type ValidatedDocumentFile,
} from '../context-documents/document-file';
import { tenantActorOf } from '../role-assignments/tenant-actor';
import {
  CreateProxyAuthorizationDto,
  ListProxyAuthorizationsQueryDto,
  VerifyProxyAuthorizationDto,
} from './dto/proxy-authorization.dto';
import { ProxyAuthorizationPolicy } from './proxy-authorization.policy';
import { ProxyAuthorizationsQueryService } from './proxy-authorizations-query.service';
import { ProxyAuthorizationsService } from './proxy-authorizations.service';

/** Autorizaciones de apoderado del conjunto de la sesión. */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.ProxyAuthorizationsManage)
@Controller('tenant/proxy-authorizations')
export class ProxyAuthorizationsController {
  constructor(
    private readonly authorizations: ProxyAuthorizationsService,
    private readonly queries: ProxyAuthorizationsQueryService,
    private readonly policy: ProxyAuthorizationPolicy,
  ) {}

  @Get()
  list(
    @CurrentTenant() { tenantId }: TenantContext,
    @Query() query: ListProxyAuthorizationsQueryDto,
  ) {
    return this.queries.list(tenantId, query);
  }

  @Post()
  @DocumentUpload()
  create(
    @CurrentTenant() context: TenantContext,
    @Body() dto: CreateProxyAuthorizationDto,
    @UploadedFile(DocumentFilePipe) document: ValidatedDocumentFile,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.authorizations.create(
      context.tenantId,
      dto,
      document,
      tenantActorOf(principal, context, meta),
    );
  }

  /** Responde 200 con la autorización que respalda la operación, o 403 `PROXY_AUTHORIZATION_DENIED`. */
  @Post('verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @CurrentTenant() { tenantId }: TenantContext,
    @Body() dto: VerifyProxyAuthorizationDto,
  ) {
    const authorization = await this.policy.assertAuthorized({
      tenantId,
      ...dto,
    });
    return {
      authorized: true,
      authorization: await this.queries.view(tenantId, authorization.id),
    };
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  revoke(
    @CurrentTenant() context: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: ReasonDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.authorizations.revoke(
      context.tenantId,
      id,
      reason,
      tenantActorOf(principal, context, meta),
    );
  }
}
