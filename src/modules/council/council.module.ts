import { Module, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { RoleAssignmentsModule } from '../role-assignments/role-assignments.module';
import { CouncilAcceptanceController } from './council-acceptance.controller';
import { CouncilAcceptanceService } from './council-acceptance.service';
import { CouncilQueryService } from './council-query.service';
import {
  buildCouncilOptions,
  COUNCIL_OPTIONS,
  type CouncilOptions,
} from './council.config';
import { CouncilController } from './council.controller';
import { CouncilService } from './council.service';
import { CouncilMember } from './entities/council-member.entity';

const councilOptionsProvider: Provider = {
  provide: COUNCIL_OPTIONS,
  inject: [ConfigService],
  useFactory: (config: ConfigService): CouncilOptions =>
    buildCouncilOptions((key) => config.get<unknown>(key)),
};

/** Consejo de administración: nombramientos con aceptación por correo e historial. */
@Module({
  imports: [
    TypeOrmModule.forFeature([CouncilMember]),
    AuditModule,
    RoleAssignmentsModule,
  ],
  controllers: [CouncilController, CouncilAcceptanceController],
  providers: [
    councilOptionsProvider,
    CouncilService,
    CouncilQueryService,
    CouncilAcceptanceService,
  ],
})
export class CouncilModule {}
