import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiContextModule } from '../ai-context/ai-context.module';
import { AuditModule } from '../audit/audit.module';
import { Property } from '../properties/entities/property.entity';
import { AssembliesQueryService } from './assemblies-query.service';
import { AssembliesController } from './assemblies.controller';
import { AssembliesService } from './assemblies.service';
import { AssemblyContextSource } from './assembly-context.source';
import { AssemblyAudit } from './assembly-lifecycle';
import { AssemblyProxiesController } from './assembly-proxies.controller';
import { AssemblyProxiesService } from './assembly-proxies.service';
import { AssemblyUploads } from './assembly-uploads';
import { AssemblyDocument } from './entities/assembly-document.entity';
import { AssemblyProxy } from './entities/assembly-proxy.entity';
import { Assembly } from './entities/assembly.entity';

/** Asambleas generales de copropietarios, su expediente documental y sus poderes. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Assembly,
      AssemblyDocument,
      AssemblyProxy,
      Property,
    ]),
    AuditModule,
    AiContextModule,
  ],
  controllers: [AssembliesController, AssemblyProxiesController],
  providers: [
    AssembliesService,
    AssembliesQueryService,
    AssemblyProxiesService,
    AssemblyUploads,
    AssemblyAudit,
    AssemblyContextSource,
  ],
  exports: [AssembliesQueryService],
})
export class AssembliesModule {}
