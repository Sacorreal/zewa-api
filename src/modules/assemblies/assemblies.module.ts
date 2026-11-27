import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { AssembliesQueryService } from './assemblies-query.service';
import { AssembliesController } from './assemblies.controller';
import { AssembliesService } from './assemblies.service';
import { AssemblyDocument } from './entities/assembly-document.entity';
import { Assembly } from './entities/assembly.entity';

/** Asambleas generales de copropietarios y su expediente documental. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Assembly, AssemblyDocument]),
    AuditModule,
  ],
  controllers: [AssembliesController],
  providers: [AssembliesService, AssembliesQueryService],
  exports: [AssembliesQueryService],
})
export class AssembliesModule {}
