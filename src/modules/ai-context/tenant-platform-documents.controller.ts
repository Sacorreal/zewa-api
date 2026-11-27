import { Controller, Get } from '@nestjs/common';
import { AuthScope } from '../auth/auth-scope';
import {
  RequireMembershipRole,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { PlatformDocumentsService } from './platform-documents.service';

/**
 * Consulta de solo lectura del contexto global de ZEWA para el administrador
 * del conjunto: le muestra qué marco general consulta el agente de IA.
 */
@RequireScope(AuthScope.Tenant)
@RequireMembershipRole(MembershipRoleName.Administrador)
@Controller('tenant/platform-documents')
export class TenantPlatformDocumentsController {
  constructor(private readonly documents: PlatformDocumentsService) {}

  @Get()
  list() {
    return this.documents.listViews();
  }
}
