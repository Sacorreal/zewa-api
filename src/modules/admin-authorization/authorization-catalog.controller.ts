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
  Query,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { auditActorOf } from '../audit/audit-actor';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal } from '../auth/auth.types';
import {
  CurrentPrincipal,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { AuthorizationCatalogService } from './authorization-catalog.service';
import {
  CapabilityQueryDto,
  CreateCapabilityDto,
  SetRoleCapabilitiesDto,
  UpdateCapabilityDto,
  UpdateRoleDto,
} from './dto/authorization-catalog.dto';

/** Catálogo de roles del conjunto: nombre, estado y capacidades. Solo el SUPERADMIN. */
@RequireScope(AuthScope.Global)
@Controller('admin/roles')
export class AdminRolesController {
  constructor(private readonly catalog: AuthorizationCatalogService) {}

  @Get()
  list() {
    return this.catalog.listRoles();
  }

  @Get(':code')
  detail(@Param('code') code: string) {
    return this.catalog.role(code);
  }

  @Patch(':code')
  update(
    @Param('code') code: string,
    @Body() dto: UpdateRoleDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.catalog.updateRole(code, dto, auditActorOf(principal, meta));
  }

  @Put(':code/capabilities')
  setCapabilities(
    @Param('code') code: string,
    @Body() { capabilityIds }: SetRoleCapabilitiesDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.catalog.setRoleCapabilities(
      code,
      capabilityIds,
      auditActorOf(principal, meta),
    );
  }
}

/** Catálogo global de capacidades. Solo el SUPERADMIN. */
@RequireScope(AuthScope.Global)
@Controller('admin/capabilities')
export class AdminCapabilitiesController {
  constructor(private readonly catalog: AuthorizationCatalogService) {}

  @Get()
  list(@Query() query: CapabilityQueryDto) {
    return this.catalog.listCapabilities(query);
  }

  @Post()
  create(
    @Body() dto: CreateCapabilityDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.catalog.createCapability(dto, auditActorOf(principal, meta));
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCapabilityDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.catalog.updateCapability(
      id,
      dto,
      auditActorOf(principal, meta),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.catalog.removeCapability(id, auditActorOf(principal, meta));
  }
}
