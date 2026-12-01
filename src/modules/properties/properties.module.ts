import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property } from './entities/property.entity';
import { PropertiesImportService } from './properties-import.service';
import { PropertiesQueryService } from './properties-query.service';
import { PropertiesController } from './properties.controller';
import { PropertiesService } from './properties.service';
import { PropertyStructureService } from './property-structure.service';
import { TenantStructureController } from './tenant-structure.controller';

/** Inmuebles (estructura del conjunto) y sus relaciones con las personas del censo. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Property, PropertyOccupant]),
    AuditModule,
  ],
  controllers: [PropertiesController, TenantStructureController],
  providers: [
    PropertiesService,
    PropertiesQueryService,
    PropertiesImportService,
    PropertyStructureService,
  ],
  exports: [PropertiesQueryService, PropertyStructureService],
})
export class PropertiesModule {}
