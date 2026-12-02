import { Controller, Get } from '@nestjs/common';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../auth/auth-scope';
import type { TenantContext } from '../auth/auth.types';
import {
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { PropertyStructureService } from './property-structure.service';

/**
 * Estructura del conjunto de la sesión (solo lectura): esquema de ubicación y
 * unidades. Es la fuente de todo selector de unidad de la UI.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(Capability.StructureView)
@Controller('tenant/structure')
export class TenantStructureController {
  constructor(private readonly structure: PropertyStructureService) {}

  @Get()
  structureOf(@CurrentTenant() { tenantId }: TenantContext) {
    return this.structure.structureOf(tenantId);
  }
}
