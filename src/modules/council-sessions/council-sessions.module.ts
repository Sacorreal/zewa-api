import { Module, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { CouncilModule } from '../council/council.module';
import { MemberSignaturesModule } from '../member-signatures/member-signatures.module';
import { UsersModule } from '../users/users.module';
import { CouncilMinutesNumbering } from './council-minutes-numbering';
import { CouncilMinutesSignatureRequests } from './council-minutes-signature-requests';
import { CouncilMinutesSignaturesController } from './council-minutes-signatures.controller';
import { CouncilMinutesSigning } from './council-minutes-signing';
import { CouncilMinutesUploads } from './council-minutes-uploads';
import { CouncilSessionAudit } from './council-session-audit';
import { CouncilSessionAttendance } from './council-session-attendance';
import { CouncilSessionClosing } from './council-session-closing';
import { CouncilSessionInvitationsController } from './council-session-invitations.controller';
import { CouncilSessionNotices } from './council-session-notices';
import { CouncilSessionsQueryService } from './council-sessions-query.service';
import {
  buildCouncilSessionsOptions,
  COUNCIL_SESSIONS_OPTIONS,
  type CouncilSessionsOptions,
} from './council-sessions.config';
import { CouncilSessionsController } from './council-sessions.controller';
import { CouncilSessionsService } from './council-sessions.service';
import { CouncilMinutesSequence } from './entities/council-minutes-sequence.entity';
import { CouncilMinutesUpload } from './entities/council-minutes-upload.entity';
import { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
import { CouncilSessionSigner } from './entities/council-session-signer.entity';
import { CouncilSession } from './entities/council-session.entity';

const councilSessionsOptionsProvider: Provider = {
  provide: COUNCIL_SESSIONS_OPTIONS,
  inject: [ConfigService],
  useFactory: (config: ConfigService): CouncilSessionsOptions =>
    buildCouncilSessionsOptions((key) => config.get<unknown>(key)),
};

/**
 * Sesiones del Consejo de administración: creación con o sin convocatoria,
 * respuestas de asistencia, cancelación, carga del acta y su consecutivo,
 * solicitud y recolección de firmas y cierre con el acta firmada.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CouncilMinutesSequence,
      CouncilMinutesUpload,
      CouncilSession,
      CouncilSessionConvocation,
      CouncilSessionInvitee,
      CouncilSessionSigner,
    ]),
    AuditModule,
    CouncilModule,
    MemberSignaturesModule,
    UsersModule,
  ],
  controllers: [
    CouncilSessionsController,
    CouncilSessionInvitationsController,
    CouncilMinutesSignaturesController,
  ],
  providers: [
    councilSessionsOptionsProvider,
    CouncilMinutesSignatureRequests,
    CouncilMinutesSigning,
    CouncilSessionClosing,
    CouncilMinutesNumbering,
    CouncilSessionsService,
    CouncilSessionsQueryService,
    CouncilSessionAttendance,
    CouncilSessionNotices,
    CouncilSessionAudit,
    CouncilMinutesUploads,
  ],
  exports: [CouncilMinutesNumbering],
})
export class CouncilSessionsModule {}
