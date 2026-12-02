import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { SanctionProcessSequence } from './entities/sanction-process-sequence.entity';
import { SanctionProcess } from './entities/sanction-process.entity';
import { SanctionProcessNumbering } from './sanction-process-numbering';
import { SanctionProcessesQueryService } from './sanction-processes-query.service';
import { SanctionProcessesController } from './sanction-processes.controller';
import { SanctionProcessesService } from './sanction-processes.service';

/** Procesos sancionatorios (PSC, IPA): listado, numeración y alta común a los flujos. */
@Module({
  imports: [
    TypeOrmModule.forFeature([SanctionProcess, SanctionProcessSequence]),
    AuditModule,
  ],
  controllers: [SanctionProcessesController],
  providers: [
    SanctionProcessesService,
    SanctionProcessesQueryService,
    SanctionProcessNumbering,
  ],
  exports: [SanctionProcessesService, SanctionProcessesQueryService],
})
export class SanctionProcessesModule {}
