import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import {
  AdminCapabilitiesController,
  AdminRolesController,
} from './authorization-catalog.controller';
import { AuthorizationCatalogService } from './authorization-catalog.service';

/** Panel global: administración del catálogo de roles y capacidades. */
@Module({
  imports: [AuditModule],
  controllers: [AdminRolesController, AdminCapabilitiesController],
  providers: [AuthorizationCatalogService],
})
export class AdminAuthorizationModule {}
