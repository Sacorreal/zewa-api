import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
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
  RequireMembershipRole,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { AssemblyProxiesService } from './assembly-proxies.service';
import { RequestProxyUploadDto } from './dto/assembly.dto';

/**
 * Registro de poderes por inmueble. Se listan en el detalle de la asamblea;
 * no hay edición ni borrado de un poder registrado.
 */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/assemblies/:id/proxies')
export class AssemblyProxiesController {
  constructor(private readonly proxies: AssemblyProxiesService) {}

  @Post()
  requestUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestProxyUploadDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.proxies.requestUpload(
      tenantId,
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Post(':proxyId/confirm')
  @HttpCode(HttpStatus.OK)
  confirmUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('proxyId', ParseUUIDPipe) proxyId: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.proxies.confirmUpload(
      tenantId,
      id,
      proxyId,
      auditActorOf(principal, meta),
    );
  }

  /** Solo cancela una subida sin verificar (409 si el poder ya está registrado). */
  @Delete(':proxyId')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelPendingUpload(
    @CurrentTenant() { tenantId }: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('proxyId', ParseUUIDPipe) proxyId: string,
  ) {
    return this.proxies.cancelPendingUpload(tenantId, id, proxyId);
  }
}
