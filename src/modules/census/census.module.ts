import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { PropertyOccupant } from '../properties/entities/property-occupant.entity';
import { PropertiesModule } from '../properties/properties.module';
import { RoleAssignmentsModule } from '../role-assignments/role-assignments.module';
import { UsersModule } from '../users/users.module';
import { CensusImportService } from './census-import.service';
import { CensusQueryService } from './census-query.service';
import { CensusWriter } from './census-writer';
import { CensusController } from './census.controller';
import { CensusService } from './census.service';

/** Censo del conjunto: propietarios y arrendatarios de cada inmueble. */
@Module({
  imports: [
    TypeOrmModule.forFeature([PropertyOccupant]),
    PropertiesModule,
    UsersModule,
    RoleAssignmentsModule,
    AuditModule,
  ],
  controllers: [CensusController],
  providers: [
    CensusService,
    CensusQueryService,
    CensusImportService,
    CensusWriter,
  ],
})
export class CensusModule {}
