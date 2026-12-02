import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiContextModule } from '../ai-context/ai-context.module';
import { AuditModule } from '../audit/audit.module';
import { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import { DefenseAnalystAgent } from './agent/defense-analyst.agent';
import { DefenseCaseFileRegistry } from './case-file/defense-case-file.registry';
import { DefenseAnalysisQueryService } from './defense-analysis-query.service';
import { DefenseAnalysisController } from './defense-analysis.controller';
import { DefenseAnalysisListener } from './defense-analysis.listener';
import { DefenseAnalysisService } from './defense-analysis.service';
import { DefenseAnalysisRevision } from './entities/defense-analysis-revision.entity';
import { DefenseAnalysis } from './entities/defense-analysis.entity';
import { DefenseDecision } from './entities/defense-decision.entity';

/**
 * Agente analista de descargos de los procesos sancionatorios. Cada tipo de
 * proceso aporta su expediente registrando una fuente en
 * `DefenseCaseFileRegistry` (lo hará el flujo IPA).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SanctionProcess,
      DefenseAnalysis,
      DefenseAnalysisRevision,
      DefenseDecision,
    ]),
    AuditModule,
    AiContextModule,
  ],
  controllers: [DefenseAnalysisController],
  providers: [
    DefenseCaseFileRegistry,
    DefenseAnalystAgent,
    DefenseAnalysisQueryService,
    DefenseAnalysisService,
    DefenseAnalysisListener,
  ],
  exports: [DefenseCaseFileRegistry],
})
export class DefenseAnalysisModule {}
