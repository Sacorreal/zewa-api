import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { FineCaseRegistry } from '../fine-assessment/case/fine-case.registry';
import { FineAssessmentModule } from '../fine-assessment/fine-assessment.module';
import { PropertiesModule } from '../properties/properties.module';
import { SanctionCasesModule } from '../sanction-cases/sanction-cases.module';
import { SanctionProcessesModule } from '../sanction-processes/sanction-processes.module';
import { SanctionSettingsModule } from '../sanction-settings/sanction-settings.module';
import { PscEvidence } from './entities/psc-evidence.entity';
import { PscIncident } from './entities/psc-incident.entity';
import { PscCasesQueryService } from './psc-cases-query.service';
import { PscCasesController } from './psc-cases.controller';
import { PscCasesService } from './psc-cases.service';
import { PscOpeningRequirements } from './psc-opening-requirements';
import { PscFineCaseSource } from './sources/psc-fine-case.source';

/**
 * Flujo PSC (Proceso Sancionatorio de Convivencia): registro del hecho y sus
 * piezas en el motor común del expediente y el tasador. Los pasos siguientes
 * (clasificación, citación, conciliación) se suman sobre este módulo.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PscIncident, PscEvidence]),
    AuditModule,
    PropertiesModule,
    SanctionProcessesModule,
    SanctionSettingsModule,
    SanctionCasesModule,
    FineAssessmentModule,
  ],
  controllers: [PscCasesController],
  providers: [
    PscOpeningRequirements,
    PscCasesService,
    PscCasesQueryService,
    PscFineCaseSource,
  ],
})
export class PscFlowModule implements OnModuleInit {
  constructor(
    private readonly fineCases: FineCaseRegistry,
    private readonly fineSource: PscFineCaseSource,
  ) {}

  onModuleInit(): void {
    this.fineCases.register(this.fineSource);
  }
}
