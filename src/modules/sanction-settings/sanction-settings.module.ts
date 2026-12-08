import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { AdminSanctionScheduleController } from './admin-sanction-schedule.controller';
import { IpaFineSetting } from './entities/ipa-fine-setting.entity';
import { SanctionScheduleEntity } from './entities/sanction-schedule.entity';
import { IpaFineSettingsService } from './ipa-fine-settings.service';
import { SanctionScheduleService } from './sanction-schedule.service';
import { SanctionSettingsController } from './sanction-settings.controller';

/** Configuración del módulo sancionatorio: cronograma y constante IPA. */
@Module({
  imports: [
    TypeOrmModule.forFeature([SanctionScheduleEntity, IpaFineSetting]),
    AuditModule,
  ],
  controllers: [SanctionSettingsController, AdminSanctionScheduleController],
  providers: [SanctionScheduleService, IpaFineSettingsService],
  exports: [SanctionScheduleService, IpaFineSettingsService],
})
export class SanctionSettingsModule {}
