import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { DefenseCaseFileRegistry } from '../defense-analysis/case-file/defense-case-file.registry';
import { DefenseAnalysisModule } from '../defense-analysis/defense-analysis.module';
import { FineCaseRegistry } from '../fine-assessment/case/fine-case.registry';
import { ConciliationStage } from '../fine-assessment/schedule/conciliation-stage';
import { FineAssessmentModule } from '../fine-assessment/fine-assessment.module';
import { PropertiesModule } from '../properties/properties.module';
import { SanctionFlowRegistry } from '../sanction-cases/flow/sanction-flow-policy';
import { SanctionCasesModule } from '../sanction-cases/sanction-cases.module';
import { PSC_TEMPLATES } from '../sanction-documents/pdf-templates/psc-templates';
import { PSC_NOTICE_EMAILS } from '../sanction-documents/psc-case-emails';
import { SanctionProcessesModule } from '../sanction-processes/sanction-processes.module';
import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';
import { SanctionSettingsModule } from '../sanction-settings/sanction-settings.module';
import { TenantsModule } from '../tenants/tenants.module';
import { UsersModule } from '../users/users.module';
import { PscConciliationStageSettings } from './conciliation/conciliation-stage-settings';
import { ConciliationStageSetting } from './conciliation/entities/conciliation-stage-setting.entity';
import { PscConciliationWaiverLink } from './conciliation/entities/psc-conciliation-waiver-link.entity';
import { PscConciliation } from './conciliation/entities/psc-conciliation.entity';
import { PscCommitteeAppointedListener } from './conciliation/psc-committee-appointed.listener';
import { PscConciliationNotices } from './conciliation/psc-conciliation-notices';
import { PscConciliationQueryService } from './conciliation/psc-conciliation-query.service';
import {
  ConciliationStageController,
  ConciliationWaiverController,
  PscConciliationController,
  PscConciliationsController,
} from './conciliation/psc-conciliation.controller';
import { PscConciliationService } from './conciliation/psc-conciliation.service';
import { PscConciliationSweeper } from './conciliation/psc-conciliation.sweeper';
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
import { PscDefenseCaseFileSource } from './sources/psc-defense-case-file.source';
import { PscFineCaseSource } from './sources/psc-fine-case.source';

/**
 * Flujo PSC (Proceso Sancionatorio de Convivencia): registro del hecho,
 * clasificación por el Consejo, fijación del valor y citación, y sus piezas en
 * el motor común del expediente y el tasador, y descargos, decisión y recursos
 * (plantillas, oficio y analista de descargos), firmeza y cierre, y la
 * conciliación previa ante el comité de convivencia (`conciliation/`).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      PscIncident,
      PscEvidence,
      ConciliationStageSetting,
      PscConciliation,
      PscConciliationWaiverLink,
    ]),
    AuditModule,
    PropertiesModule,
    SanctionProcessesModule,
    SanctionSettingsModule,
    SanctionCasesModule,
    FineAssessmentModule,
    DefenseAnalysisModule,
    TenantsModule,
    UsersModule,
  ],
  controllers: [
    PscCasesController,
    PscConciliationController,
    PscConciliationsController,
    ConciliationStageController,
    ConciliationWaiverController,
  ],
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
    PscDefenseCaseFileSource,
    PscConciliationStageSettings,
    PscConciliationNotices,
    PscConciliationService,
    PscConciliationQueryService,
    PscConciliationSweeper,
    PscCommitteeAppointedListener,
  ],
})
export class PscFlowModule implements OnModuleInit {
  constructor(
    private readonly fineCases: FineCaseRegistry,
    private readonly fineSource: PscFineCaseSource,
    private readonly flows: SanctionFlowRegistry,
    private readonly caseValues: PscCaseValues,
    private readonly defenseCases: DefenseCaseFileRegistry,
    private readonly defenseSource: PscDefenseCaseFileSource,
    private readonly conciliationStage: ConciliationStage,
    private readonly conciliationSettings: PscConciliationStageSettings,
  ) {}

  onModuleInit(): void {
    this.conciliationStage.register(this.conciliationSettings);
    this.fineCases.register(this.fineSource);
    this.defenseCases.register(this.defenseSource);
    this.flows.register({
      processType: SanctionProcessType.Coexistence,
      templates: PSC_TEMPLATES,
      emails: PSC_NOTICE_EMAILS,
      caseValues: (manager, context) => this.caseValues.of(manager, context),
      // CA-15: la resolución va motivada aun sin descargos, y el Consejo puede
      // no imponer la sanción si las pruebas no acreditan el hecho.
      councilRules: {
        noDefenseConceptRequired: true,
        noDefenseCanNotImpose: true,
      },
    });
  }
}
