import { Module, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { InvitationsModule } from '../invitations/invitations.module';
import { RoleAssignmentsModule } from '../role-assignments/role-assignments.module';
import { CouncilAcceptanceController } from './council-acceptance.controller';
import { CouncilAcceptanceService } from './council-acceptance.service';
import { CouncilMemberActivation } from './council-member-activation';
import { CouncilNotificationRecipient } from './council-notification-recipient';
import { CouncilQueryService } from './council-query.service';
import { CouncilSettingsController } from './council-settings.controller';
import { CouncilSettingsService } from './council-settings.service';
import {
  buildCouncilOptions,
  COUNCIL_OPTIONS,
  type CouncilOptions,
} from './council.config';
import { CouncilController } from './council.controller';
import { CouncilService } from './council.service';
import { CouncilMember } from './entities/council-member.entity';
import { CouncilSettings } from './entities/council-settings.entity';

const councilOptionsProvider: Provider = {
  provide: COUNCIL_OPTIONS,
  inject: [ConfigService],
  useFactory: (config: ConfigService): CouncilOptions =>
    buildCouncilOptions((key) => config.get<unknown>(key)),
};

/**
 * Consejo de administración: nombramientos con aceptación por correo,
 * historial y correo colectivo de notificaciones (`CouncilNotificationRecipient`).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([CouncilMember, CouncilSettings]),
    AuditModule,
    InvitationsModule,
    RoleAssignmentsModule,
  ],
  controllers: [
    CouncilSettingsController,
    CouncilController,
    CouncilAcceptanceController,
  ],
  providers: [
    councilOptionsProvider,
    CouncilService,
    CouncilQueryService,
    CouncilAcceptanceService,
    CouncilMemberActivation,
    CouncilSettingsService,
    CouncilNotificationRecipient,
  ],
  exports: [CouncilNotificationRecipient, CouncilQueryService],
})
export class CouncilModule {}
