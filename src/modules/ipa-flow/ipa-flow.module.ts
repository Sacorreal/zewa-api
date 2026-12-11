import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { DefenseCaseFileRegistry } from '../defense-analysis/case-file/defense-case-file.registry';
import { DefenseAnalysisModule } from '../defense-analysis/defense-analysis.module';
import { FineCaseRegistry } from '../fine-assessment/case/fine-case.registry';
import { FineAssessmentModule } from '../fine-assessment/fine-assessment.module';
import { PropertiesModule } from '../properties/properties.module';
import { SanctionCasesModule } from '../sanction-cases/sanction-cases.module';
import { SanctionFlowRegistry } from '../sanction-cases/flow/sanction-flow-policy';
import { IPA_TEMPLATES } from '../sanction-documents/pdf-templates/ipa-templates';
import { IPA_NOTICE_EMAILS } from '../sanction-documents/case-emails';
import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';
import { SanctionProcessesModule } from '../sanction-processes/sanction-processes.module';
import { SanctionSettingsModule } from '../sanction-settings/sanction-settings.module';
import { IpaBatchItem } from './entities/ipa-batch-item.entity';
import { IpaBatch } from './entities/ipa-batch.entity';
import { IpaBatchConfirmation } from './ipa-batch-confirmation';
import { IpaBatchesController } from './ipa-batches.controller';
import { IpaBatchesService } from './ipa-batches.service';
import { IpaFineFacts } from './ipa-fine-facts';
import { IpaUnitAssessor } from './ipa-unit-assessment';
import { IpaDefenseCaseFileSource } from './sources/ipa-defense-case-file.source';
import { IpaFineCaseSource } from './sources/ipa-fine-case.source';

/**
 * Flujo IPA (Incumplimiento Participación Asamblea): apertura por listado y
 * registro de sus piezas en el motor común del expediente, el tasador y el
 * analista de descargos.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([IpaBatch, IpaBatchItem]),
    AuditModule,
    PropertiesModule,
    SanctionProcessesModule,
    SanctionSettingsModule,
    SanctionCasesModule,
    FineAssessmentModule,
    DefenseAnalysisModule,
  ],
  controllers: [IpaBatchesController],
  providers: [
    IpaFineFacts,
    IpaUnitAssessor,
    IpaBatchesService,
    IpaBatchConfirmation,
    IpaFineCaseSource,
    IpaDefenseCaseFileSource,
  ],
})
export class IpaFlowModule implements OnModuleInit {
  constructor(
    private readonly flows: SanctionFlowRegistry,
    private readonly fineCases: FineCaseRegistry,
    private readonly defenseCases: DefenseCaseFileRegistry,
    private readonly fineSource: IpaFineCaseSource,
    private readonly defenseSource: IpaDefenseCaseFileSource,
  ) {}

  onModuleInit(): void {
    this.flows.register({
      processType: SanctionProcessType.AssemblyParticipation,
      templates: IPA_TEMPLATES,
      emails: IPA_NOTICE_EMAILS,
    });
    this.fineCases.register(this.fineSource);
    this.defenseCases.register(this.defenseSource);
  }
}
