import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { CouncilModule } from '../council/council.module';
import { UsersModule } from '../users/users.module';
import { CouncilMinutesNumbering } from './council-minutes-numbering';
import { CouncilMinutesUploads } from './council-minutes-uploads';
import { CouncilSessionAudit } from './council-session-audit';
import { CouncilSessionAttendance } from './council-session-attendance';
import { CouncilSessionInvitationsController } from './council-session-invitations.controller';
import { CouncilSessionNotices } from './council-session-notices';
import { CouncilSessionsQueryService } from './council-sessions-query.service';
import { CouncilSessionsController } from './council-sessions.controller';
import { CouncilSessionsService } from './council-sessions.service';
import { CouncilMinutesSequence } from './entities/council-minutes-sequence.entity';
import { CouncilMinutesUpload } from './entities/council-minutes-upload.entity';
import { CouncilSessionConvocation } from './entities/council-session-convocation.entity';
import { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
import { CouncilSession } from './entities/council-session.entity';

/**
 * Sesiones del Consejo de administración: creación con o sin convocatoria,
 * respuestas de asistencia, cancelación, carga del acta y su consecutivo.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CouncilMinutesSequence,
      CouncilMinutesUpload,
      CouncilSession,
      CouncilSessionConvocation,
      CouncilSessionInvitee,
    ]),
    AuditModule,
    CouncilModule,
    UsersModule,
  ],
  controllers: [CouncilSessionsController, CouncilSessionInvitationsController],
  providers: [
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
