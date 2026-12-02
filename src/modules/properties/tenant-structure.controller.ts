import { Controller, Get } from '@nestjs/common';
import { AuthScope } from '../auth/auth-scope';
import type { TenantContext } from '../auth/auth.types';
import {
  CurrentTenant,
  RequireMembershipRole,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { PropertyStructureService } from './property-structure.service';

/**
 * Estructura del conjunto de la sesión (solo lectura): esquema de ubicación y
 * unidades. Es la fuente de todo selector de unidad de la UI.
 */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/structure')
export class TenantStructureController {
  constructor(private readonly structure: PropertyStructureService) {}

  @Get()
  structureOf(@CurrentTenant() { tenantId }: TenantContext) {
    return this.structure.structureOf(tenantId);
  }
}
