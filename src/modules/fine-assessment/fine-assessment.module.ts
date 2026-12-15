import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiContextModule } from '../ai-context/ai-context.module';
import { AssembliesModule } from '../assemblies/assemblies.module';
import { AuditModule } from '../audit/audit.module';
import { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import { MinimumWagesModule } from '../minimum-wages/minimum-wages.module';
import { UsersModule } from '../users/users.module';
import { FineAssessmentService } from './assessment/fine-assessment.service';
import { FineAssessor } from './assessment/fine-assessor';
import { FineReferenceValues } from './assessment/fine-reference-values';
import { FineCaseRegistry } from './case/fine-case.registry';
import { FineClassificationAgent } from './classification/fine-classification.agent';
import { FineClassificationService } from './classification/fine-classification.service';
import { FineAssessment } from './entities/fine-assessment.entity';
import { FineClassificationConfirmation } from './entities/fine-classification-confirmation.entity';
import { FineClassification } from './entities/fine-classification.entity';
import { FineScheduleProposal } from './entities/fine-schedule-proposal.entity';
import { FineSchedule } from './entities/fine-schedule.entity';
import { FineAssessmentListener } from './fine-assessment.listener';
import { FineProcessController } from './fine-process.controller';
import { FineProcesses } from './fine-processes';
import { FineSchedulesController } from './fine-schedules.controller';
import { ConciliationStage } from './schedule/conciliation-stage';
import { FineScheduleAgent } from './schedule/fine-schedule.agent';
import { FineScheduleQueryService } from './schedule/fine-schedule-query.service';
import { FineScheduleService } from './schedule/fine-schedule.service';

/**
 * Agente tasador de multas (IPA y PSC): tabla de tasación propuesta por el
 * agente y confirmada por el administrador, clasificación PSC y cálculo
 * determinista. Cada tipo de proceso aporta su expediente registrando una
 * fuente en `FineCaseRegistry`; los flujos fijan el valor con
 * `FineAssessmentService.fix` o tasan antes de abrir el proceso con `FineAssessor`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SanctionProcess,
      FineScheduleProposal,
      FineSchedule,
      FineClassification,
      FineClassificationConfirmation,
      FineAssessment,
    ]),
    AuditModule,
    AiContextModule,
    AssembliesModule,
    MinimumWagesModule,
    UsersModule,
  ],
  controllers: [FineSchedulesController, FineProcessController],
  providers: [
    FineCaseRegistry,
    FineProcesses,
    FineScheduleAgent,
    FineScheduleQueryService,
    FineScheduleService,
    FineClassificationAgent,
    FineClassificationService,
    FineReferenceValues,
    FineAssessor,
    FineAssessmentService,
    FineAssessmentListener,
    ConciliationStage,
  ],
  exports: [
    FineCaseRegistry,
    ConciliationStage,
    FineClassificationService,
    FineAssessor,
    FineAssessmentService,
    FineScheduleQueryService,
  ],
})
export class FineAssessmentModule {}
