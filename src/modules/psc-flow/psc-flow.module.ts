import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { FineCaseRegistry } from '../fine-assessment/case/fine-case.registry';
import { FineAssessmentModule } from '../fine-assessment/fine-assessment.module';
import { PropertiesModule } from '../properties/properties.module';
import { SanctionFlowRegistry } from '../sanction-cases/flow/sanction-flow-policy';
import { SanctionCasesModule } from '../sanction-cases/sanction-cases.module';
import { PSC_TEMPLATES } from '../sanction-documents/pdf-templates/psc-templates';
import { PSC_NOTICE_EMAILS } from '../sanction-documents/psc-case-emails';
import { SanctionProcessesModule } from '../sanction-processes/sanction-processes.module';
import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';
import { SanctionSettingsModule } from '../sanction-settings/sanction-settings.module';
import { PscEvidence } from './entities/psc-evidence.entity';
import { PscIncident } from './entities/psc-incident.entity';
import { PscCasesQueryService } from './psc-cases-query.service';
import { PscCasesController } from './psc-cases.controller';
import { PscCasesService } from './psc-cases.service';
import { PscClassificationListener } from './psc-classification.listener';
import { PscClassificationService } from './psc-classification.service';
import { PscOpeningRequirements } from './psc-opening-requirements';
import { PscCaseValues } from './psc-case-values';
import { PscStaffNotices } from './psc-staff-notices';
import { PscSummonsDeliveryListener } from './psc-summons-delivery.listener';
import { PscSummonsService } from './psc-summons.service';
import { PscFineCaseSource } from './sources/psc-fine-case.source';

/**
 * Flujo PSC (Proceso Sancionatorio de Convivencia): registro del hecho,
 * clasificación por el Consejo, fijación del valor y citación, y sus piezas en
 * el motor común del expediente y el tasador. Los pasos siguientes
 * (descargos, firmeza, conciliación) se suman sobre este módulo.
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
    PscStaffNotices,
    PscClassificationService,
    PscClassificationListener,
    PscCaseValues,
    PscSummonsService,
    PscSummonsDeliveryListener,
  ],
})
export class PscFlowModule implements OnModuleInit {
  constructor(
    private readonly fineCases: FineCaseRegistry,
    private readonly fineSource: PscFineCaseSource,
    private readonly flows: SanctionFlowRegistry,
    private readonly caseValues: PscCaseValues,
  ) {}

  onModuleInit(): void {
    this.fineCases.register(this.fineSource);
    this.flows.register({
      processType: SanctionProcessType.Coexistence,
      templates: PSC_TEMPLATES,
      emails: PSC_NOTICE_EMAILS,
      caseValues: (manager, context) => this.caseValues.of(manager, context),
    });
  }
}
