import { Module, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { CouncilModule } from '../council/council.module';
import { DefenseAnalysisModule } from '../defense-analysis/defense-analysis.module';
import { TenantsModule } from '../tenants/tenants.module';
import { UsersModule } from '../users/users.module';
import { BulkCaseActions } from './actions/bulk-case-actions';
import { CouncilCaseActions } from './actions/council-case-actions';
import { OfficeCaseActions } from './actions/office-case-actions';
import { CaseActs } from './acts/case-acts';
import { CaseNotifiedListener } from './case-notified.listener';
import { CaseRecipients } from './case-recipients';
import { CaseRespondents } from './case-respondents';
import { CaseSubmissions } from './case-submissions';
import { CaseUnitOfWork } from './case-unit-of-work';
import { SanctionAttachment } from './entities/sanction-attachment.entity';
import { SanctionCaseFile } from './entities/sanction-case-file.entity';
import { SanctionDocument } from './entities/sanction-document.entity';
import { SanctionJudicialRuling } from './entities/sanction-judicial-ruling.entity';
import { SanctionNotification } from './entities/sanction-notification.entity';
import { SanctionPhysicalNotice } from './entities/sanction-physical-notice.entity';
import { SanctionProcessStatusChange } from './entities/sanction-process-status-change.entity';
import { SanctionResolutionSequence } from './entities/sanction-resolution-sequence.entity';
import { SanctionSubmission } from './entities/sanction-submission.entity';
import { SanctionFlowRegistry } from './flow/sanction-flow-policy';
import {
  buildSanctionLinkOptions,
  SANCTION_LINK_OPTIONS,
  SanctionCaseLinks,
} from './links/sanction-case-links';
import { CasePublicController } from './public/case-public.controller';
import { CasePublicService } from './public/case-public.service';
import { CaseQueryService } from './queries/case-query.service';
import { SanctionAttachments } from './sanction-attachments.service';
import { SanctionCaseBulkController } from './sanction-case-bulk.controller';
import { SanctionCaseController } from './sanction-case.controller';
import { SanctionCaseDocuments } from './sanction-case-documents';
import { SanctionCaseLifecycle } from './sanction-case-lifecycle';
import { SanctionCaseNotices } from './sanction-case-notices';
import { SanctionNoticeDeliveryListener } from './sanction-notice-delivery.listener';
import { SanctionResolutionNumbering } from './sanction-resolution-numbering';
import { CaseTimerRunner } from './timer/case-timer-runner';
import { SanctionDeadlineSweeper } from './timer/sanction-deadline.sweeper';

const linkOptionsProvider: Provider = {
  provide: SANCTION_LINK_OPTIONS,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    buildSanctionLinkOptions((key) => config.get<unknown>(key)),
};

/** Piezas que usan los flujos de cada tipo (IPA, PSC). */
const ENGINE = [
  CaseUnitOfWork,
  SanctionCaseLifecycle,
  SanctionResolutionNumbering,
  SanctionCaseDocuments,
  SanctionCaseNotices,
  SanctionAttachments,
  SanctionCaseLinks,
  SanctionFlowRegistry,
  CaseRecipients,
  CaseRespondents,
  CaseActs,
  CaseTimerRunner,
  SanctionDeadlineSweeper,
];

/**
 * Motor común del expediente sancionatorio (IPA y PSC): estados, documentos,
 * notificaciones, archivos, formularios públicos, acciones de cada rol y
 * temporizador. Cada flujo registra su política (plantillas) y su apertura.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SanctionCaseFile,
      SanctionProcessStatusChange,
      SanctionResolutionSequence,
      SanctionAttachment,
      SanctionSubmission,
      SanctionDocument,
      SanctionNotification,
      SanctionPhysicalNotice,
      SanctionJudicialRuling,
    ]),
    AuditModule,
    CouncilModule,
    DefenseAnalysisModule,
    TenantsModule,
    UsersModule,
  ],
  controllers: [
    SanctionCaseBulkController,
    SanctionCaseController,
    CasePublicController,
  ],
  providers: [
    ...ENGINE,
    linkOptionsProvider,
    SanctionNoticeDeliveryListener,
    CaseNotifiedListener,
    CouncilCaseActions,
    OfficeCaseActions,
    BulkCaseActions,
    CaseSubmissions,
    CasePublicService,
    CaseQueryService,
  ],
  exports: ENGINE,
})
export class SanctionCasesModule {}
