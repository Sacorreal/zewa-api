import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { Tenant } from '../tenants/entities/tenant.entity';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property } from './entities/property.entity';
import { PropertyParking } from './entities/property-parking.entity';
import { PropertiesImportService } from './properties-import.service';
import { PropertiesQueryService } from './properties-query.service';
import { PropertiesController } from './properties.controller';
import { PropertiesService } from './properties.service';
import { PropertyStructureService } from './property-structure.service';
import { TenantStructureController } from './tenant-structure.controller';
import { UnitLocationSchemes } from './unit-location/unit-location-schemes';

/** Inmuebles (estructura del conjunto) y sus relaciones con las personas del censo. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Property,
      PropertyParking,
      PropertyOccupant,
      Tenant,
    ]),
    AuditModule,
  ],
  controllers: [PropertiesController, TenantStructureController],
  providers: [
    PropertiesService,
    PropertiesQueryService,
    PropertiesImportService,
    PropertyStructureService,
    UnitLocationSchemes,
  ],
  exports: [
    PropertiesQueryService,
    PropertyStructureService,
    UnitLocationSchemes,
  ],
})
export class PropertiesModule {}
