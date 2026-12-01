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
 * Torres y apartamentos del conjunto de la sesión (solo lectura). Es la fuente
 * de todo selector de torre y apartamento de la UI.
 */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/structure')
export class TenantStructureController {
  constructor(private readonly structure: PropertyStructureService) {}

  @Get()
  towers(@CurrentTenant() { tenantId }: TenantContext) {
    return this.structure.towers(tenantId);
  }
}
