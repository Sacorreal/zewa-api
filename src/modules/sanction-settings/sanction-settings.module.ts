import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { AdminSanctionScheduleController } from './admin-sanction-schedule.controller';
import { CouncilAuthorityService } from './council-authority.service';
import { CouncilAuthoritySetting } from './entities/council-authority-setting.entity';
import { IpaFineSetting } from './entities/ipa-fine-setting.entity';
import { SanctionScheduleEntity } from './entities/sanction-schedule.entity';
import { IpaFineSettingsService } from './ipa-fine-settings.service';
import { SanctionScheduleService } from './sanction-schedule.service';
import { SanctionSettingsController } from './sanction-settings.controller';

/** Configuración del módulo sancionatorio: cronograma, constante IPA y facultad del Consejo. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SanctionScheduleEntity,
      IpaFineSetting,
      CouncilAuthoritySetting,
    ]),
    AuditModule,
  ],
  controllers: [SanctionSettingsController, AdminSanctionScheduleController],
  providers: [
    SanctionScheduleService,
    IpaFineSettingsService,
    CouncilAuthorityService,
  ],
  exports: [
    SanctionScheduleService,
    IpaFineSettingsService,
    CouncilAuthorityService,
  ],
})
export class SanctionSettingsModule {}
