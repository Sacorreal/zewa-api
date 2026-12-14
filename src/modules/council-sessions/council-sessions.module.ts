import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { CouncilMinutesNumbering } from './council-minutes-numbering';
import { CouncilSessionsController } from './council-sessions.controller';
import { CouncilMinutesSequence } from './entities/council-minutes-sequence.entity';

/** Sesiones del Consejo de administración: por ahora, el consecutivo de sus actas. */
@Module({
  imports: [TypeOrmModule.forFeature([CouncilMinutesSequence]), AuditModule],
  controllers: [CouncilSessionsController],
  providers: [CouncilMinutesNumbering],
  exports: [CouncilMinutesNumbering],
})
export class CouncilSessionsModule {}
