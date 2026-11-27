import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { TenantsModule } from '../tenants/tenants.module';
import { AgentContextComposer } from './agent-context/agent-context.composer';
import { ProcessContextRegistry } from './agent-context/process-context.registry';
import { PlatformDocument } from './entities/platform-document.entity';
import { PlatformDocumentsController } from './platform-documents.controller';
import { PlatformDocumentsService } from './platform-documents.service';
import { TenantPlatformDocumentsController } from './tenant-platform-documents.controller';

/**
 * Contexto documental del agente de IA: administra el contexto global de ZEWA
 * y compone las capas (plataforma → conjunto → proceso). Los módulos de cada
 * proceso registran su fuente en `ProcessContextRegistry`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PlatformDocument]),
    AuditModule,
    TenantsModule,
  ],
  controllers: [PlatformDocumentsController, TenantPlatformDocumentsController],
  providers: [
    PlatformDocumentsService,
    ProcessContextRegistry,
    AgentContextComposer,
  ],
  exports: [AgentContextComposer, ProcessContextRegistry],
})
export class AiContextModule {}
