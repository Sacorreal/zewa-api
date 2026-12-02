import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AiContextModule } from './modules/ai-context/ai-context.module';
import { AssembliesModule } from './modules/assemblies/assemblies.module';
import { SanctionProcessesModule } from './modules/sanction-processes/sanction-processes.module';
import { AdminClientsModule } from './modules/admin-clients/admin-clients.module';
import { AuthModule } from './modules/auth/auth.module';
import { InvitationsModule } from './modules/invitations/invitations.module';
import { PropertiesModule } from './modules/properties/properties.module';
import { CensusModule } from './modules/census/census.module';
import { CouncilModule } from './modules/council/council.module';
import { TenantWorkspaceModule } from './modules/tenant-workspace/tenant-workspace.module';
import { AppConfigModule, DatabaseModule } from './shared/config';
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
    EmailNotificationsModule,
    StorageModule,
    StorageDevModule.forEnvironment(process.env.NODE_ENV),
    RateLimitModule,
    HealthModule,
    AuthModule,
    InvitationsModule,
    AdminClientsModule,
    TenantWorkspaceModule,
    PropertiesModule,
    CensusModule,
    AssembliesModule,
    SanctionProcessesModule,
    CouncilModule,
    AiContextModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
