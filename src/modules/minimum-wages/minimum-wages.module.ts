import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { MinimumWage } from './entities/minimum-wage.entity';
import { MinimumWagesController } from './minimum-wages.controller';
import { MinimumWagesService } from './minimum-wages.service';

/** Valor de referencia global: SMMLV por año, registrado por el SUPERADMIN. */
@Module({
  imports: [TypeOrmModule.forFeature([MinimumWage]), AuditModule],
  controllers: [MinimumWagesController],
  providers: [MinimumWagesService],
  exports: [MinimumWagesService],
})
export class MinimumWagesModule {}
