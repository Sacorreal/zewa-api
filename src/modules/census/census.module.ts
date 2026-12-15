import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { PropertyOccupant } from '../properties/entities/property-occupant.entity';
import { PropertiesModule } from '../properties/properties.module';
import { RoleAssignmentsModule } from '../role-assignments/role-assignments.module';
import { UsersModule } from '../users/users.module';
import { CensusQueryService } from './census-query.service';
import { CensusWriter } from './census-writer';
import { CensusController } from './census.controller';
import { CensusService } from './census.service';
import { PropertyPet } from './entities/property-pet.entity';
import { PropertyVehicle } from './entities/property-vehicle.entity';
import { CensusImportService } from './import/census-import.service';
import { PetsService } from './pets/pets.service';
import { UnitRecords } from './unit-records/unit-records';
import { UnitRecordsController } from './unit-records/unit-records.controller';
import { VehiclePlates } from './vehicles/vehicle-plates';
import { VehiclesService } from './vehicles/vehicles.service';

/**
 * Censo del conjunto: propietarios, arrendatarios y residentes de cada
 * inmueble, y los vehículos y mascotas de cada unidad.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PropertyOccupant, PropertyVehicle, PropertyPet]),
    PropertiesModule,
    UsersModule,
    RoleAssignmentsModule,
    AuditModule,
  ],
  controllers: [CensusController, UnitRecordsController],
  providers: [
    CensusService,
    CensusQueryService,
    CensusImportService,
    CensusWriter,
    UnitRecords,
    VehiclePlates,
    VehiclesService,
    PetsService,
  ],
})
export class CensusModule {}
