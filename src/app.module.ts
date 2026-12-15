import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AiContextModule } from './modules/ai-context/ai-context.module';
import { AssembliesModule } from './modules/assemblies/assemblies.module';
import { MinimumWagesModule } from './modules/minimum-wages/minimum-wages.module';
import { IpaFlowModule } from './modules/ipa-flow/ipa-flow.module';
import { PscFlowModule } from './modules/psc-flow/psc-flow.module';
import { SanctionCaseDevModule } from './modules/sanction-cases/dev/sanction-case-dev.module';
import { SanctionCasesModule } from './modules/sanction-cases/sanction-cases.module';
import { SanctionProcessesModule } from './modules/sanction-processes/sanction-processes.module';
import { SanctionSettingsModule } from './modules/sanction-settings/sanction-settings.module';
import { AdminClientsModule } from './modules/admin-clients/admin-clients.module';
import { AuthModule } from './modules/auth/auth.module';
import { AuthorizationModule } from './modules/authorization/authorization.module';
import { AdminAuthorizationModule } from './modules/admin-authorization/admin-authorization.module';
import { MembersModule } from './modules/members/members.module';
import { ProxyAuthorizationsModule } from './modules/proxy-authorizations/proxy-authorizations.module';
import { InvitationsModule } from './modules/invitations/invitations.module';
import { PropertiesModule } from './modules/properties/properties.module';
import { CensusModule } from './modules/census/census.module';
import { CouncilModule } from './modules/council/council.module';
import { CouncilSessionsModule } from './modules/council-sessions/council-sessions.module';
import { MemberProfileModule } from './modules/member-profile/member-profile.module';
import { MemberSignaturesModule } from './modules/member-signatures/member-signatures.module';
import { DefenseAnalysisModule } from './modules/defense-analysis/defense-analysis.module';
import { FineAssessmentModule } from './modules/fine-assessment/fine-assessment.module';
import { TenantWorkspaceModule } from './modules/tenant-workspace/tenant-workspace.module';
import { TenantEmailBrandResolver } from './modules/tenants/tenant-email-brand';
import { TenantsModule } from './modules/tenants/tenants.module';
import { AiModule } from './shared/ai';
import { AppConfigModule, DatabaseModule } from './shared/config';
import { NodeEnv } from './shared/config/environment';
import { EventBusModule } from './shared/events';
import { HealthModule } from './shared/health';
import { EmailNotificationsModule } from './shared/notifications';
import { RateLimitModule } from './shared/security/rate-limit';
import { StorageDevModule, StorageModule } from './shared/storage';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    EventBusModule,
    // El temporizador de los expedientes no corre en las pruebas (se invoca a mano).
    ...(process.env.NODE_ENV === NodeEnv.Test
      ? []
      : [ScheduleModule.forRoot()]),
    EmailNotificationsModule.forRoot({
      imports: [TenantsModule],
      tenantBrandSource: TenantEmailBrandResolver,
    }),
    AiModule,
    StorageModule,
    StorageDevModule.forEnvironment(process.env.NODE_ENV),
    RateLimitModule,
    HealthModule,
    AuthorizationModule,
    AuthModule,
    InvitationsModule,
    AdminClientsModule,
    TenantWorkspaceModule,
    PropertiesModule,
    CensusModule,
    AssembliesModule,
    SanctionProcessesModule,
    SanctionSettingsModule,
    SanctionCasesModule,
    SanctionCaseDevModule.forEnvironment(process.env.NODE_ENV),
    IpaFlowModule,
    PscFlowModule,
    CouncilModule,
    CouncilSessionsModule,
    MemberSignaturesModule,
    MemberProfileModule,
    AiContextModule,
    MinimumWagesModule,
    DefenseAnalysisModule,
    FineAssessmentModule,
    MembersModule,
    ProxyAuthorizationsModule,
    AdminAuthorizationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
