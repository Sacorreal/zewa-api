import { Controller, Get } from '@nestjs/common';
import { Capability } from '../authorization/capability-keys';
import { RequireCapability } from '../authorization/decorators/require-capability.decorator';
import { AuthScope } from '../auth/auth-scope';
import { RequireScope } from '../auth/decorators/auth.decorators';
import { PlatformDocumentsService } from './platform-documents.service';

/**
 * Consulta de solo lectura del contexto global de ZEWA para el administrador
 * del conjunto: le muestra qué marco general consulta el agente de IA.
 */
@RequireScope(AuthScope.Tenant)
@RequireCapability(
  Capability.TenantDocumentsView,
  Capability.TenantDocumentsManage,
)
@Controller('tenant/platform-documents')
export class TenantPlatformDocumentsController {
  constructor(private readonly documents: PlatformDocumentsService) {}

  @Get()
  list() {
    return this.documents.listViews();
  }
}
